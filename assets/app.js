'use strict';

(() => {
    const $ = id => document.getElementById(id);

    const prefsKey = 'lesointech.phone.v1.preferences';
    const historyKey = 'lesointech.phone.v1.history';
    const pageSizeKey = 'lesointech.phone.cdr.pageSize';

    const fields = [
        'displayName',
        'domain',
        'user',
        'auth',
        'wss',
        'stun',
        'turn',
        'dtmf'
    ];

    let ua = null;
    let current = null;
    let registered = false;
    let account = null;
    let logs = [];
    let audioContext;
    let ringTimer;
    let ringing = false;

    let page = 1;
    let pageSize = '10';

    let history = load(historyKey, []);

    if (!Array.isArray(history)) {
        history = [];
    }

    let prefs = load(prefsKey, {});

    if (!prefs || typeof prefs !== 'object') {
        prefs = {};
    }

    try {
        const saved = localStorage.getItem(pageSizeKey);

        if (['10', '25', '50', '100', 'all'].includes(saved)) {
            pageSize = saved;
        }
    } catch {}

    /* =========================================
 *      *    LOCAL STORAGE
 *           *    ========================================= */

    function load(key, fallback) {
        try {
            return JSON.parse(localStorage.getItem(key)) ?? fallback;
        } catch {
            return fallback;
        }
    }

    function store(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            notify('Browser storage unavailable; history is temporary.');
        }
    }

    /* =========================================
 *      *    NOTIFICATIONS AND DIAGNOSTICS
 *           *    ========================================= */

    function notify(message) {
        $('notice').textContent = message;
        $('notice').hidden = !message;
    }

    function log(message) {
        logs.push(
            new Date().toLocaleTimeString() + '  ' + message
        );
        logs = logs.slice(-200);
        $('logs').textContent = logs.join('\n');
        $('logs').scrollTop = $('logs').scrollHeight;
    }

    function status(label, kind = '') {
        $('registration').textContent = label;
        $('registration').className = 'badge ' + kind;
    }

    function state(label) {
        $('callState').textContent = label;
        log(label);
    }

    function duration(seconds) {
        return [
            Math.floor(seconds / 60),
            seconds % 60
        ].map(n => String(n).padStart(2, '0')).join(':');
    }

    /* =========================================
 *      *    CALL CONTROL STATE
 *           *    ========================================= */

    function update() {
        const active = !!current;

        const established =
            active && current.answered;

        const incoming =
            active &&
            current.direction === 'Incoming' &&
            !current.answered &&
            !current.answering;
        $('call').disabled = !registered || active;
        $('answer').disabled = !incoming;
        $('hangup').disabled = !active;
        $('mute').disabled = !established;
        $('hold').disabled = !established;
        $('destination').disabled = active;
        $('backspace').disabled = active;
        $('register').disabled = active;
        $('disconnect').disabled = !ua || active;
        $('mute').textContent =
            active && current.muted
                ? 'Unmute'
                : 'Mute';
        $('hold').textContent =
            active && current.held
                ? 'Resume'
                : 'Hold';
        $('mute').classList.toggle(
            'active-control',
            !!current?.muted
        );
        $('hold').classList.toggle(
            'active-control',
            !!current?.held
        );
    }

    /* =========================================
 *      *    SIP ACCOUNT VALIDATION
 *           *    ========================================= */

    function validate() {
        const domain = $('domain').value.trim();

        const user = $('user').value.trim();

        const wss = $('wss').value.trim();

        if (
            !/^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(domain) ||
            !/^[a-zA-Z0-9_.+!~*'%-]+$/.test(user)
        ) {
            throw Error(
                'Enter a valid SIP domain and extension.'
            );
        }

        let url;

        try {
            url = new URL(wss);
        } catch {
            throw Error('Enter a valid WebSocket URL.');
        }

        if (
            url.protocol !== 'wss:' ||
            url.username ||
            url.password ||
            url.hash ||
            url.search
        ) {
            throw Error(
                'Use a secure wss:// URL without credentials, query parameters or fragments.'
            );
        }

        const iceServers = [];

        const stun = $('stun').value.trim() || 'stun:stun.l.google.com:19302';

        const turn = $('turn').value.trim();

        if (stun) {
            if (!/^stuns?:[^\s]+$/i.test(stun)) {
                throw Error('Invalid STUN URL.');
            }
            iceServers.push({
                urls: stun
            });
        }

        if (turn) {
            if (!/^turns?:[^\s]+$/i.test(turn)) {
                throw Error('Invalid TURN URL.');
            }

            if (
                !$('turnUser').value ||
                !$('turnPass').value
            ) {
                throw Error(
                    'Enter TURN username and password.'
                );
            }
            iceServers.push({
                urls: turn,
                username: $('turnUser').value,
                credential: $('turnPass').value
            });
        }

        return {
            domain,
            user,
            wss,
            iceServers,
            dtmf: $('dtmf').value
        };
    }

    /* =========================================
 *      *    SIP DISCONNECT
 *           *    ========================================= */

    function disconnect() {
        if (current) return;

        try {
            sessionStorage.removeItem(
                'lesointech.phone.sessionRegistration.v1'
            );
        } catch (_) {}

        const old = ua;
        ua = null;
        registered = false;
        account = null;

        if (old) {
            old.stop();
        }
        $('password').value = '';
        $('turnPass').value = '';
        status('Offline');
        $('accountLabel').textContent = 'No account';
        state('Ready to connect');
        update();
    }

    /* =========================================
 *      *    SIP REGISTRATION
 *           *    ========================================= */

    $('accountForm').addEventListener('submit', e => {
        e.preventDefault();

        if (current) return;
        notify('');

        if (!window.JsSIP) {
            notify(
                'SIP library unavailable. Check local application files.'
            );
            return;
        }

        try {
            const config = validate();

            const password = $('password').value;

            const sessionCredentials = {
                password: password,
                turnUser: $('turnUser').value,
                turnPass: $('turnPass').value
            };

            try {
                sessionStorage.removeItem(
                    'lesointech.phone.sessionRegistration.v1'
                );
            } catch (_) {}

            const auth = $('auth').value.trim();

            const display = $('displayName').value.trim();

            const candidate = new JsSIP.UA({
                sockets: [
                    new JsSIP.WebSocketInterface(config.wss)
                ],
                uri: 'sip:' + config.user + '@' + config.domain,
                password: password,
                authorization_user: auth || config.user,
                display_name: display || config.user,
                register: true,
                session_timers: false
            });

            if (ua) {
                const old = ua;
                ua = null;
                old.stop();
            }
            ua = candidate;
            account = config;
            registered = false;

            if ($('remember').checked) {
                prefs = Object.fromEntries(
                    fields.map(k => [k, $(k).value])
                );
                store(prefsKey, prefs);
            } else {
                prefs = {};

                try {
                    localStorage.removeItem(prefsKey);
                } catch {}
            }

            const on = (event, fn) => {
                candidate.on(event, data => {
                    if (ua === candidate) {
                        fn(data || {});
                    }
                });
            };
            on('connecting', () => {
                registered = false;
                status('Connecting', 'warn');
                log('WebSocket connecting');
                update();
            });
            on('connected', () => {
                status('Registering', 'warn');
                log('WebSocket connected');
            });
            on('registered', () => {
                registered = true;

                try {
                    if ($('remember').checked) {
                        sessionStorage.setItem(
                            'lesointech.phone.sessionRegistration.v1',
                            JSON.stringify({
                                user: config.user,
                                domain: config.domain,
                                wss: config.wss,
                                credentials: sessionCredentials
                            })
                        );
                    }
                } catch (_) {}
                status('Registered', 'ok');
                $('accountLabel').textContent =
                    config.user + '@' + config.domain;
                log('SIP registration successful');
                notify('');

                if (!current) {
                    state('Ready to call');
                }
                update();
            });
            on('unregistered', () => {
                registered = false;
                status('Unregistered', 'warn');
                log('SIP unregistered');
                update();
            });
            on('registrationFailed', d => {
                registered = false;
                status('Registration failed', 'bad');
                notify(
                    'Registration failed: ' + safeCause(d)
                );
                log(
                    'Registration failed: ' + safeCause(d)
                );
                update();
            });
            on('disconnected', () => {
                registered = false;
                status('Disconnected', 'bad');
                log(
                    'WebSocket disconnected; reconnect may be attempted'
                );
                update();
            });
            on('newRTCSession', d => {
                attach(
                    d.session,
                    d.originator === 'remote'
                        ? 'Incoming'
                        : 'Outgoing'
                );
            });
            status('Connecting', 'warn');
            $('password').value = '';
            $('turnPass').value = '';
            $('settings').close();
            update();
            unlockAudio();
            candidate.start();
        } catch (err) {
            notify(
                err instanceof Error &&
                /^(Enter|Use|Invalid)/.test(err.message)
                    ? err.message
                    : 'Could not initialize SIP account. Check values and browser support.'
            );
            log('Registration setup failed');
        }
    });

    /* =========================================
 *      *    SIP RESPONSE AND MEDIA OPTIONS
 *           *    ========================================= */

    function safeCause(d) {
        const cause = String(d?.cause || 'Unknown');

        const known = Object.values(
            window.JsSIP?.C?.causes || {}
        );

        const code = Number(
            d?.response?.status_code ||
            d?.message?.status_code
        );

        return (
            known.includes(cause) ? cause : 'Unknown'
        ) + (
            code >= 100 && code <= 699
                ? ' (SIP ' + code + ')'
                : ''
        );
    }

    function options() {
        return {
            mediaConstraints: {
                audio: $('mic').value
                    ? {
                        deviceId: {
                            exact: $('mic').value
                        }
                    }
                    : true,
                video: false
            },
            pcConfig: {
                iceServers: account?.iceServers || []
            },
            rtcOfferConstraints: {
                offerToReceiveAudio: true,
                offerToReceiveVideo: false
            }
        };
    }

    /* =========================================
 *      *    INCOMING AND OUTGOING CALL SESSION
 *           *    ========================================= */

    function attach(session, direction) {
        if (current) {
            if (direction === 'Incoming') {
                session.terminate({
                    status_code: 486,
                    reason_phrase: 'Busy Here'
                });
                addHistory({
                    number:
                        session.remote_identity?.uri?.user ||
                        'Unknown',
                    direction,
                    started: Date.now(),
                    duration: 0,
                    status: 'Busy',
                    account:
                        account?.user + '@' + account?.domain
                });
            } else {
                session.terminate();
            }

            return;
        }

        const c = {
            session,
            direction,
            number:
                session.remote_identity?.uri?.user ||
                $('destination').value ||
                'Unknown',
            started: Date.now(),
            answered: 0,
            muted: false,
            held: false,
            answering: false,
            account:
                account?.user + '@' + account?.domain
        };
        current = c;
        $('remoteLabel').textContent = c.number;
        $('timer').textContent = '00:00';
        $('mediaState').textContent = 'Media negotiating';
        state(
            direction === 'Incoming'
                ? 'Incoming call'
                : 'Dialing'
        );

        if (direction === 'Incoming') {
            startRing();
        }

        const on = (event, fn) => {
            session.on(event, d => {
                if (current === c) {
                    fn(d || {});
                }
            });
        };
        function peer(pc) {
            if (!pc || c.pc === pc) return;
            c.pc = pc;

            const audio = $('remoteAudio');

            const attachTracks = () => {
                if (current !== c) return;

                const tracks = pc.getReceivers()
                    .map(r => r.track)
                    .filter(t => t && t.kind === 'audio');

                if (tracks.length) {
                    audio.srcObject = new MediaStream(tracks);
                    audio.play().catch(() => {
                        notify(
                            'Audio playback blocked. Click Audio setup and enable microphone or test speaker.'
                        );
                    });
                }
            };
            pc.addEventListener('track', attachTracks);
            attachTracks();

            const change = () => {
                if (current !== c) return;
                $('mediaState').textContent =
                    'ICE: ' +
                    pc.iceConnectionState +
                    ' · ' +
                    (pc.connectionState || '');

                if (
                    ['failed', 'disconnected']
                        .includes(pc.iceConnectionState)
                ) {
                    log('ICE ' + pc.iceConnectionState);
                }
            };
            pc.addEventListener(
                'iceconnectionstatechange',
                change
            );
            pc.addEventListener(
                'connectionstatechange',
                change
            );
            change();
        }
        on('peerconnection', d => {
            peer(d.peerconnection);
        });
        peer(session.connection);
        on('progress', () => {
            state(
                direction === 'Incoming'
                    ? 'Incoming call'
                    : 'Ringing / early media'
            );
        });

        const answered = () => {
            if (!c.answered) {
                c.answered = Date.now();
            }
            stopRing();
            state('Answered');
            update();
        };
        on('accepted', answered);
        on('confirmed', () => {
            if (!c.answered) {
                answered();
            }
            log('Call confirmed');
        });
        on('hold', d => {
            if (d.originator === 'local') {
                c.held = true;
            }
            state(
                d.originator === 'local'
                    ? 'On hold'
                    : 'Remote hold'
            );
            update();
        });
        on('unhold', d => {
            if (d.originator === 'local') {
                c.held = false;
            }
            state(
                c.held ? 'On hold' : 'Answered'
            );
            update();
        });
        on('muted', () => {
            c.muted = true;
            update();
        });
        on('unmuted', () => {
            c.muted = false;
            update();
        });
        on('ended', d => {
            finish(c, 'Answered', safeCause(d));
        });
        on('failed', d => {
            const cause = safeCause(d);

            let result =
                c.answered ? 'Answered' :
                c.rejected ? 'Rejected' :
                /busy/i.test(cause) ? 'Busy' :
                /reject/i.test(cause) ? 'Rejected' :
                direction === 'Incoming' ? 'Missed' :
                /no answer|expires/i.test(cause) ? 'No answer' :
                /cancel/i.test(cause) ? 'Canceled' :
                'Failed';
            finish(c, result, cause);
        });
        on('getusermediafailed', () => {
            notify(
                'Microphone access failed. Check browser permissions and device selection.'
            );
        });

        for (const name of [
            'peerconnection:createofferfailed',
            'peerconnection:createanswerfailed',
            'peerconnection:setlocaldescriptionfailed',
            'peerconnection:setremotedescriptionfailed'
        ]) {
            on(name, () => {
                log(
                    'WebRTC negotiation error: ' +
                    name.split(':')[1]
                );
            });
        }
        update();
    }

    /* =========================================
 *      *    CALL COMPLETION
 *           *    ========================================= */

    function finish(c, result, cause) {
        if (current !== c) return;
        stopRing();

        const secs = c.answered
            ? Math.max(
                0,
                Math.floor(
                    (Date.now() - c.answered) / 1000
                )
            )
            : 0;
        addHistory({
            number: c.number,
            direction: c.direction,
            started: c.started,
            duration: secs,
            status: result,
            account: c.account,
            cause
        });
        current = null;
        $('remoteAudio').pause();
        $('remoteAudio').srcObject = null;
        $('mediaState').textContent = 'Media idle';
        $('timer').textContent = duration(secs);
        state('Call ended · ' + result);
        log('Call outcome: ' + cause);
        update();
    }

    /* =========================================
 *      *    OUTGOING CALL
 *           *    ========================================= */

    $('call').onclick = () => {
        if (!registered || current) return;
        notify('');

        const dest = $('destination').value.trim();

        if (!dest) {
            notify('Enter a destination number.');

            return;
        }

        let target = dest;

        if (!/^sips?:/i.test(target)) {
            target = 'sip:' + target +
                (
                    target.includes('@')
                        ? ''
                        : '@' + account.domain
                );
        }

        try {
            if (!JsSIP.URI.parse(target)) {
                throw Error();
            }
            unlockAudio();
            ua.call(target, options());
        } catch {
            notify(
                'Could not dial. Check the destination and browser media permissions.'
            );
            log('Dial setup failed');
        }
    };

    /* =========================================
 *      *    ANSWER CALL
 *           *    ========================================= */

    $('answer').onclick = () => {
        if (
            !current ||
            current.direction !== 'Incoming' ||
            current.answering
        ) return;

        const c = current;

        try {
            unlockAudio();
            c.answering = true;
            stopRing();
            state('Answering');
            update();
            c.session.answer(options());
        } catch {
            c.answering = false;
            startRing();
            update();
            notify('Could not answer call.');
        }
    };

    /* =========================================
 *      *    END OR REJECT CALL
 *           *    ========================================= */

    $('hangup').onclick = () => {
        if (!current) return;

        try {
            if (
                current.direction === 'Incoming' &&
                !current.answered
            ) {
                current.rejected = true;
                current.session.terminate({
                    status_code: 486,
                    reason_phrase: 'Busy Here'
                });
            } else {
                current.session.terminate();
            }
        } catch {
            notify('Call termination failed.');
        }
    };

    /* =========================================
 *      *    MUTE AND HOLD
 *           *    ========================================= */

    $('mute').onclick = () => {
        if (!current?.answered) return;

        try {
            current.muted
                ? current.session.unmute({
                    audio: true
                })
                : current.session.mute({
                    audio: true
                });
        } catch {
            notify('Mute operation failed.');
        }
    };

    $('hold').onclick = () => {
        if (!current?.answered) return;

        try {
            if (!(
                current.held
                    ? current.session.unhold()
                    : current.session.hold()
            )) {
                notify(
                    'Hold operation unavailable; try again.'
                );
            }
        } catch {
            notify('Hold operation failed.');
        }
    };

    /* =========================================
 *      *    DIALPAD
 *           *    ========================================= */

    const keys = [
        '1', '2', '3',
        '4', '5', '6',
        '7', '8', '9',
        '*', '0', '#'
    ];

    const letters = [
        '', 'ABC', 'DEF',
        'GHI', 'JKL', 'MNO',
        'PQRS', 'TUV', 'WXYZ',
        '', '+', ''
    ];

    function digit(k) {
        if (current) {
            if (current.answered) {
                try {
                    current.session.sendDTMF(k, {
                        transportType: account.dtmf
                    });
                    log('DTMF sent');
                } catch {
                    notify('DTMF unavailable.');
                }
            }

            return;
        }
        $('destination').value += k;
    }

    keys.forEach((k, i) => {
        const b = document.createElement('button');

        const s = document.createElement('small');
        b.type = 'button';
        b.textContent = k;
        s.textContent = letters[i];
        b.append(s);
        b.onclick = () => digit(k);
        $('pad').append(b);
    });

    $('backspace').onclick = () => {
        $('destination').value =
            $('destination').value.slice(0, -1);
    };

    $('destination').addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            $('call').click();
        }
    });

    /* =========================================
 *      *    CALL TIMER
 *           *    ========================================= */

    setInterval(() => {
        if (current?.answered) {
            $('timer').textContent = duration(
                Math.floor(
                    (Date.now() - current.answered) / 1000
                )
            );
        }
    }, 250);

    /* =========================================
 *      *    AUDIO AND RINGTONE
 *           *    ========================================= */

    function unlockAudio() {
        try {
            audioContext ||= new (
                window.AudioContext ||
                window.webkitAudioContext
            )();
            audioContext.resume().catch(() => {});
        } catch {}
    }

    function tone() {
        if (
            !audioContext ||
            audioContext.state !== 'running'
        ) return;

        const o = audioContext.createOscillator();

        const g = audioContext.createGain();
        o.frequency.value = 440;
        g.gain.value = 0.06;
        o.connect(g);
        g.connect(audioContext.destination);
        o.start();
        o.stop(audioContext.currentTime + 0.35);
    }

    const ringOscillators = new Set();
    let incomingRingBuffer = null;

    function playIncomingRing() {
        if (!audioContext || audioContext.state !== 'running') {
            return;
        }

        if (!incomingRingBuffer) {
            const sampleRate = audioContext.sampleRate;
            const length = Math.round(1.74 * sampleRate);

            incomingRingBuffer = audioContext.createBuffer(
                1,
                length,
                sampleRate
            );

            const samples = incomingRingBuffer.getChannelData(0);
            const burstLength = Math.round(0.76 * sampleRate);

            let peak = 0;

            for (const offset of [0, 0.98]) {
                const first = Math.round(offset * sampleRate);

                let phase = 0;

                for (let i = 0; i < burstLength && first + i < length; i++) {
                    const t = i / sampleRate;

                    const frequency = Math.floor(t * 26) % 2 === 0
                        ? 1060
                        : 1490;

                    phase += 2 * Math.PI * frequency / sampleRate;

                    const envelope =
                        Math.min(1, t / 0.016) *
                        Math.min(1, (0.76 - t) / 0.035);

                    const sample = envelope * (
                        Math.sin(phase) +
                        0.24 * Math.sin(3 * phase) +
                        0.0912 * Math.sin(5 * phase)
                    );

                    samples[first + i] = sample;
                    peak = Math.max(peak, Math.abs(sample));
                }
            }

            if (peak > 0) {
                for (let i = 0; i < length; i++) {
                    samples[i] *= 0.02 / peak;
                }
            }
        }

        const source = audioContext.createBufferSource();

        source.buffer = incomingRingBuffer;
        source.connect(audioContext.destination);

        ringOscillators.add(source);

        source.onended = () => {
            ringOscillators.delete(source);
            source.disconnect();
        };

        source.start();
    }

    function startRing() {
        stopRing();
        ringing = true;
        playIncomingRing();

        ringTimer = setInterval(() => {
            if (ringing) {
                playIncomingRing();
            }
        }, 4000);
    }

    function stopRing() {
        ringing = false;
        clearInterval(ringTimer);
        ringTimer = undefined;

        for (const source of ringOscillators) {
            try {
                source.stop();
            } catch {}
        }

        ringOscillators.clear();
    }

    /* =========================================
 *      *    AUDIO DEVICE MANAGEMENT
 *           *    ========================================= */

    async function devices() {
        if (!navigator.mediaDevices?.enumerateDevices) {
            $('audioInfo').textContent =
                'Secure context and supported browser required.';

            return;
        }

        const list =
            await navigator.mediaDevices.enumerateDevices();

        for (const [id, kind] of [
            ['mic', 'audioinput'],
            ['speaker', 'audiooutput']
        ]) {
            const select = $(id);

            const previous = select.value;
            select.replaceChildren(
                new Option('System default', '')
            );
            list.filter(d => d.kind === kind)
                .forEach((d, i) => {
                    select.add(
                        new Option(
                            d.label || kind + ' ' + (i + 1),
                            d.deviceId
                        )
                    );
                });

            if (
                [...select.options]
                    .some(o => o.value === previous)
            ) {
                select.value = previous;
            }
        }

        if (!$('remoteAudio').setSinkId) {
            $('speaker').disabled = true;
            $('audioInfo').textContent =
                'Speaker selection is not supported by this browser.';
        }
    }

    $('enableMic').onclick = async () => {
        try {
            unlockAudio();

            const stream =
                await navigator.mediaDevices.getUserMedia({
                    audio: true
                });
            stream.getTracks().forEach(t => t.stop());
            await devices();
            $('audioInfo').textContent = 'Microphone ready.';
        } catch {
            $('audioInfo').textContent =
                'Microphone access denied or device unavailable.';
        }
    };

    $('speaker').onchange = async () => {
        try {
            await $('remoteAudio').setSinkId(
                $('speaker').value
            );
            $('audioInfo').textContent = 'Speaker selected.';
        } catch {
            $('audioInfo').textContent =
                'Could not change speaker.';
        }
    };

    $('testSound').onclick = () => {
        unlockAudio();
        tone();
        $('remoteAudio').play().catch(() => {});
        $('audioInfo').textContent =
            'Played test tone on system default output.';
    };

    /* =========================================
 *      *    SETTINGS DIALOGS
 *           *    ========================================= */

    $('audioBtn').onclick = () => {
        $('audio').showModal();
        devices().catch(() => {
            $('audioInfo').textContent =
                'Unable to list audio devices.';
        });
    };

    $('settingsBtn').onclick = () => {
        $('settings').showModal();
    };

    $('disconnect').onclick = () => {
        disconnect();
        $('settings').close();
    };

    document.querySelectorAll('[data-close]')
        .forEach(b => {
            b.onclick = () => $(b.dataset.close).close();
        });

    /* =========================================
 *      *    CALL HISTORY STORAGE
 *           *    ========================================= */

    function addHistory(record) {
        page = 1;
        history.unshift(record);
        history = history.slice(0, 500);
        store(historyKey, history);
        renderHistory();
    }

    /* =========================================
 *      *    CALL HISTORY SEARCH AND FILTER
 *           *    ========================================= */

    function filtered() {
        const q = $('search').value.toLowerCase();

        const f = $('filter').value;

        return history.filter(x =>
            (
                !f ||
                (
                    f === 'Missed'
                        ? x.status === 'Missed'
                        : x.direction === f
                )
            )
            &&
            [
                x.number,
                x.status,
                x.account
            ].some(v =>
                String(v || '')
                    .toLowerCase()
                    .includes(q)
            )
        );
    }

    /* =========================================
 *      *    CDR PAGE SIZE SELECTOR
 *           *    ========================================= */

    const pageLabel = document.createElement('label');

    pageLabel.className = 'cdr-page-size';

    pageLabel.textContent = 'Rows per page: ';

    const pageSelect = document.createElement('select');

    pageSelect.id = 'cdrPageSize';

    pageSelect.setAttribute(
        'aria-label',
        'Rows per page'
    );

    for (const v of ['10', '25', '50', '100', 'all']) {
        pageSelect.add(
            new Option(
                v === 'all' ? 'All' : v,
                v
            )
        );
    }

    pageSelect.value = pageSize;

    pageLabel.append(pageSelect);

    /* =========================================
 *      *    CDR PAGINATION NAVIGATION
 *           *    ========================================= */

    const pagination = document.createElement('nav');

    pagination.className = 'cdr-pagination';

    pagination.setAttribute(
        'aria-label',
        'Call history pagination'
    );

    const historyFooter =
        document.querySelector('.history-foot');

    historyFooter.insertBefore(
        pageLabel,
        $('clearHistory')
    );

    historyFooter.insertBefore(
        pagination,
        $('clearHistory')
    );

    pageSelect.onchange = () => {
        pageSize = pageSelect.value;
        page = 1;

        try {
            localStorage.setItem(
                pageSizeKey,
                pageSize
            );
        } catch {}
        renderHistory();
    };

    function renderPages(total) {
        pagination.replaceChildren();
        function button(
            label,
            target,
            disabled = false,
            active = false
        ) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.disabled = disabled;
            b.setAttribute(
                'aria-label',
                label === '‹'
                    ? 'Previous page'
                    : label === '›'
                        ? 'Next page'
                        : 'Page ' + label
            );

            if (active) {
                b.className = 'current-page';
                b.setAttribute(
                    'aria-current',
                    'page'
                );
            }
            b.onclick = () => {
                page = target;
                renderHistory();
            };
            pagination.append(b);
        }
        button('‹', page - 1, page === 1);

        const visible = [
            ...new Set([
                1,
                total,
                ...Array.from(
                    { length: 5 },
                    (_, i) => page + i - 2
                ).filter(p => p >= 1 && p <= total)
            ])
        ].sort((a, b) => a - b);

        let last = 0;

        for (const p of visible) {
            if (p - last > 1) {
                const dots = document.createElement('span');
                dots.textContent = '…';
                dots.className = 'page-ellipsis';
                pagination.append(dots);
            }
            button(
                String(p),
                p,
                false,
                p === page
            );
            last = p;
        }
        button('›', page + 1, page === total);
    }

    /* =========================================
 *      *    RENDER CALL HISTORY
 *           *    ========================================= */

    function renderHistory() {
        const allRows = filtered();

        const limit = pageSize === 'all'
            ? Math.max(1, allRows.length)
            : Number(pageSize);

        const pageCount = Math.max(
            1,
            Math.ceil(allRows.length / limit)
        );
        page = Math.min(page, pageCount);

        const start = (page - 1) * limit;

        const rows = allRows.slice(
            start,
            start + limit
        );

        const body = $('history');
        body.replaceChildren();

        for (const x of rows) {
            const tr = document.createElement('tr');

            const a = tr.insertCell();

            const n = document.createElement('strong');

            const sub = document.createElement('small');
            n.textContent = x.number;
            sub.textContent =
                x.direction + ' · ' + (x.account || '');
            a.append(n, sub);

            const badge = document.createElement('span');
            badge.className = 'badge ' + (
                x.status === 'Answered'
                    ? 'ok'
                    : x.status === 'Missed' ||
                      x.status === 'Failed'
                        ? 'bad'
                        : 'warn'
            );
            badge.textContent = x.status;
            tr.insertCell().append(badge);
            tr.insertCell().textContent =
                new Date(x.started).toLocaleString();
            tr.insertCell().textContent =
                duration(x.duration || 0);

            const b = document.createElement('button');
            b.textContent = 'Redial';
            b.onclick = () => {
                if (current) {
                    notify('End the current call first.');

                    return;
                }
                $('destination').value = x.number;
                $('destination').focus();
            };
            tr.insertCell().append(b);
            body.append(tr);
        }

        if (!rows.length) {
            const tr = body.insertRow();

            const td = tr.insertCell();
            td.colSpan = 5;
            td.className = 'empty';
            td.textContent =
                'No matching calls yet. Your call history will appear here.';
        }
        $('count').textContent = allRows.length
            ? 'Showing ' +
              (start + 1) +
              '–' +
              (start + rows.length) +
              ' of ' +
              allRows.length +
              ' records'
            : 'Showing 0 records';
        renderPages(pageCount);
        document.querySelector('.table-wrap').scrollTop = 0;
    }

    /* =========================================
 *      *    HISTORY FILTER EVENTS
 *           *    ========================================= */

    $('search').oninput =

    $('filter').onchange = () => {
        page = 1;
        renderHistory();
    };

    /* =========================================
 *      *    CLEAR CALL HISTORY
 *           *    ========================================= */

    $('clearHistory').onclick = () => {
        if (
            confirm(
                'Clear all local call history on this browser?'
            )
        ) {
            history = [];
            page = 1;
            store(historyKey, history);
            renderHistory();
        }
    };

    /* =========================================
 *      *    EXPORT CALL HISTORY AS CSV
 *           *    ========================================= */

    $('export').onclick = () => {
        const csv = v => {
            let s = String(v ?? '');

            if (/^[\s]*[=+\-@\t\r]/.test(s)) {
                s = "'" + s;
            }

            return '"' + s.replace(/"/g, '""') + '"';
        };

        const rows = [
            [
                'Number',
                'Direction',
                'Status',
                'Date',
                'Duration seconds',
                'Account',
                'Cause'
            ],
            ...filtered().map(x => [
                x.number,
                x.direction,
                x.status,
                new Date(x.started).toISOString(),
                x.duration,
                x.account,
                x.cause
            ])
        ];

        const url = URL.createObjectURL(
            new Blob(
                [
                    rows.map(
                        r => r.map(csv).join(',')
                    ).join('\r\n')
                ],
                {
                    type: 'text/csv;charset=utf-8'
                }
            )
        );

        const a = document.createElement('a');
        a.href = url;
        a.download = 'lesointech-call-history.csv';
        a.click();
        setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );
    };

    /* =========================================
 *      *    COPY AND CLEAR DIAGNOSTICS
 *           *    ========================================= */

    $('copyLog').onclick = async () => {
        try {
            await navigator.clipboard.writeText(
                logs.join('\n')
            );
            notify('Diagnostics copied.');
        } catch {
            notify(
                'Clipboard unavailable; select and copy the visible logs.'
            );
        }
    };

    $('clearLog').onclick = () => {
        logs = [];
        $('logs').textContent = '';
    };

    /* =========================================
 *      *    AUTO COPYRIGHT YEAR
 *           *    ========================================= */

    const footer = document.querySelector('main > footer');

    if (footer) {
        const copyright = document.createElement('div');
        copyright.className = 'footer-copyright';
        footer.append(copyright);

        const updateCopyright = () => {
            copyright.textContent =
                '© ' +
                new Date().getFullYear() +
                ' Lesointech. All rights reserved.';
        };
        updateCopyright();
        setInterval(updateCopyright, 60000);
    }

    /* =========================================
 *      *    RESTORE ACCOUNT PREFERENCES
 *           *    ========================================= */

    function persistAccountPreferences() {
        try {
            if ($('remember').checked) {
                prefs = Object.fromEntries(
                    fields.map(k => [k, $(k).value])
                );
                localStorage.setItem(
                    prefsKey,
                    JSON.stringify(prefs)
                );
            } else {
                prefs = {};
                localStorage.removeItem(prefsKey);
            }
        } catch (error) {
            console.error('Account preferences storage failed:', error);
            notify('Unable to save account settings on this device.');
        }
    }

    for (const k of fields) {
        if (typeof prefs[k] === 'string') {
            $(k).value = prefs[k];
        }
        $(k).addEventListener('input', () => {
            if ($('remember').checked) {
                persistAccountPreferences();
            }
        });
        $(k).addEventListener('change', () => {
            if ($('remember').checked) {
                persistAccountPreferences();
            }
        });
    }

    $('remember').checked = Object.keys(prefs).length > 0;

    $('remember').addEventListener(
        'change',
        persistAccountPreferences
    );

    /* =========================================
 *      *    BROWSER EVENTS
 *           *    ========================================= */

    $('remoteAudio').addEventListener('error', () => {
        log('Remote audio playback error');
    });

    window.addEventListener('pagehide', () => {
        try {
            ua?.stop();
        } catch {}
    });

    window.addEventListener('pageshow', e => {
        if (e.persisted) {
            location.reload();
        }
    });

    /* =========================================
 *      *    APPLICATION INITIALIZATION
 *           *    ========================================= */

    if (!window.isSecureContext) {
        notify(
            'HTTPS is required for microphone access (localhost is also supported for testing).'
        );
    }

    if (!window.JsSIP) {
        notify(
            'JsSIP library not loaded. Check deployment.'
        );
    } else {
        JsSIP.debug.disable();
        log('JsSIP ' + JsSIP.version + ' loaded');
    }

    update();

    renderHistory();

    /* SESSION AUTO REGISTRATION */

    $('remember').addEventListener('change', () => {
        if (!$('remember').checked) {
            try {
                sessionStorage.removeItem(
                    'lesointech.phone.sessionRegistration.v1'
                );
            } catch (_) {}
        }
    });

    setTimeout(() => {
        try {
            if (ua || current || !$('remember').checked) {
                return;
            }

            const saved = JSON.parse(
                sessionStorage.getItem(
                    'lesointech.phone.sessionRegistration.v1'
                ) || 'null'
            );

            if (!saved || !saved.credentials ||
                !saved.credentials.password) {
                return;
            }

            if (
                saved.user !== $('user').value.trim() ||
                saved.domain !== $('domain').value.trim() ||
                saved.wss !== $('wss').value.trim()
            ) {
                return;
            }
            $('password').value =
                saved.credentials.password;
            $('turnUser').value =
                saved.credentials.turnUser || '';
            $('turnPass').value =
                saved.credentials.turnPass || '';
            $('accountForm').requestSubmit();
        } catch (error) {
            console.error('Auto registration failed', error);
        }
    }, 800);
})();


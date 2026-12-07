# Lesointech WebPhone

**Open communication. Built for everyone.**

Lesointech WebPhone is a lightweight, browser-based WebRTC
SIP softphone designed for developers, telecom providers,
system integrators and businesses.

The application uses HTML, CSS, JavaScript, WebRTC and JsSIP
without requiring a separate frontend application framework.

## Features

- Responsive and modern user interface
- Browser-based SIP registration
- Secure WebSocket connectivity
- Incoming and outgoing call controls
- Answer, reject and hang up
- Call duration and session status
- Mute and unmute
- Hold and resume
- DTMF support
- Microphone and speaker selection
- Browser-local call history
- Call history search and filtering
- CDR pagination
- 10, 25, 50, 100 and all records per page
- CSV export
- Connection and media diagnostics
- Customizable white-label branding
- No external application database required

## Technology Stack

- HTML5
- CSS3
- JavaScript
- WebRTC
- SIP over WebSocket
- JsSIP 3.14.0
- Browser LocalStorage

## Requirements

- WebRTC-supported web browser
- HTTPS-enabled web server
- WebRTC-compatible SIP server
- Secure WebSocket (WSS) endpoint
- Valid SIP credentials
- Microphone permission
- Appropriate SIP routing and media configuration

## Installation

Clone or download this repository.

```bash
git clone https://github.com/fr-apan/lesointech-webphone.git
```

Deploy the project files to an HTTPS-enabled web server
such as Apache or Nginx.

Open the application URL in your web browser.

No frontend compilation or build process is required.

## SIP Configuration

Open Account Settings and provide your SIP account details.

Example configuration:

| Setting | Example |
|---|---|
| Display name | Test User |
| SIP domain | sip.example.com |
| Extension | 1001 |
| Authentication username | 1001 |
| SIP password | Your SIP password |
| WebSocket URL | wss://sip.example.com:8089/ws |

These values are examples only.

Your actual SIP settings must be provided by your
telephony service provider or PBX administrator.

## PBX Compatibility

The application is intended for standards-compatible
WebRTC SIP environments, including:

- Asterisk
- FreePBX
- Issabel
- FreeSWITCH
- Kamailio-based SIP infrastructure
- Other compatible SIP platforms

Compatibility depends on the server's WebSocket,
authentication, media and call-routing configuration.

## White-Label Customization

Edit the following file:

```text
assets/config.js
```

Available branding settings include:

- Application name
- Company name
- Logo text
- Tagline
- Browser storage namespace
- CSV export filename

Modify the stylesheet to customize colors and other
visual design properties.

## Project Structure

```text
lesointech-webphone/
├── index.html
├── assets/
│   ├── app.js
│   ├── config.js
│   ├── style.css
│   └── vendor/
├── README.md
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
└── .gitignore
```

## Privacy and Security

SIP passwords are not intentionally persisted in browser
LocalStorage.

Call history and optional non-secret SIP preferences are
stored locally in the browser.

Call history represents browser-observed call events and
is not an authoritative network billing CDR.

Use HTTPS and secure WebSocket connections.

Never commit real SIP credentials, API keys, private
certificates or confidential configuration files.

## Development Status

Version: 1.0.0

Initial release candidate.

SIP registration and call functionality must be validated
against the target SIP infrastructure before production use.

## Contributions

Bug reports, feature suggestions, documentation improvements
and pull requests are welcome.

## License

License details will be provided upon authorized public release.

Bundled third-party dependencies retain their respective
copyright and license notices.

## Project

Lesointech WebPhone

GitHub: https://github.com/fr-apan

## Acknowledgements

This project uses JsSIP and standard WebRTC technologies.

Thanks to the open-source VoIP developer community.

---

**Lesointech — Open communication. Built for everyone.**

# Security Policy

## Data and Authentication Model

RolePilot runs in the user's browser. Browser-only mode stores records in that
browser profile's local storage; anyone with access to the same profile and
origin can access that data. Use a trusted device and export a backup before
clearing browser data.

Optional Google sign-in and Firebase sync use the user's own Firebase project.
Firebase web configuration is public client configuration, not a service
credential. Firestore security rules must be deployed and should restrict
records to the authenticated user's UID. Never place a service-account key or
other privileged credential in client code or this repository.

## Reporting a Vulnerability

Please do not publish exploitable vulnerabilities in a public issue. Use GitHub
Private Vulnerability Reporting for this repository if available, or contact
the maintainer through [jasonpauledwards.com](https://jasonpauledwards.com/).
Include affected files, reproduction steps, impact, and relevant logs with
credentials and personal data removed.

## Supported Versions

Security updates are applied to the `main` branch.

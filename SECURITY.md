# Security

## Reporting a problem

Please report vulnerabilities privately through GitHub's **Report a vulnerability** button on this repository (Security → Advisories). Don't open a public issue. You'll get a reply within a few days.

## How the app protects you

- **Audio stays on the device.** Microphone audio is processed in the browser and discarded. Only the derived breathing trace and summary are stored.
- **Passkey and Google sign-in.** No passwords are stored. Google sign-in uses the authorization-code flow with PKCE, a one-time state and nonce, and strict ID-token checks. Sessions use random tokens kept only as hashes on the server, in `HttpOnly`, `Secure`, `SameSite=Strict` cookies.
- **Request protection.** Writes must come from the app's own origin and be JSON. Inputs are validated against strict schemas with size limits, and the API is rate-limited per client address, taken only from trusted proxies so a faked `X-Forwarded-For` header doesn't help.
- **Strict browser policy.** A tight Content Security Policy, no third-party scripts or fonts, framing blocked, and microphone permission limited to the app.
- **Isolation.** Each account only sees its own data. Push notifications go only to known browser push services.
- **Account deletion** removes all of a user's server-side data.

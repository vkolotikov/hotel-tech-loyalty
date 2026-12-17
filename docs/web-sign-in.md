# Web sign-in and trial registration

The full suite and the five product pages share Login.tsx and SignInMethods.tsx. Both pages offer configured providers and a visible email field. A visitor can request a one-time code or choose “Use a password”. The code field accepts paste and autofill and checks the sixth digit automatically. A new visitor can reach the business form from either page. Returning staff land in the same workspace as they do with a password. Only submitting the business form starts a trial. The member portal, native apps, invitation links and billing handoff keep their own sign-in paths.

## Enabling providers

Use the canonical HTTPS origin in APP_URL for the web client. Each client is independent. A missing setting hides that choice. Configure these as private Laravel Cloud environment variables and deploy the configuration. Keep them out of browser builds, API responses, logs and version control.

| Provider | Callback to register | Private environment settings |
|---|---|---|
| [Google web client](https://developers.google.com/identity/openid-connect/openid-connect) | https://app.hexa-tech.uk/api/v1/auth/social/google/callback | SIGNIN_GOOGLE_CLIENT_ID and SIGNIN_GOOGLE_CLIENT_SECRET |
| [Apple Services ID](https://developer.apple.com/help/account/identifiers/register-a-services-id/) | https://app.hexa-tech.uk/api/v1/auth/social/apple/callback | SIGNIN_APPLE_SERVICES_ID, SIGNIN_APPLE_TEAM_ID, SIGNIN_APPLE_KEY_ID and SIGNIN_APPLE_PRIVATE_KEY |
| [Microsoft web client](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) | https://app.hexa-tech.uk/api/v1/auth/social/microsoft/callback | SIGNIN_MICROSOFT_CLIENT_ID and SIGNIN_MICROSOFT_CLIENT_SECRET |

Use a separate Google client for basic identity scopes. Choose the web platform for Microsoft with organisational and personal accounts. Use the client secret value. For Apple associate the Services ID with a primary App ID that supports Sign in with Apple. Register the web domain and return URL. Store the signing key as PEM with real newlines or escaped newlines. The server signs short-lived Apple client secrets. Register the transactional sender with [Apple private email relay](https://developer.apple.com/documentation/signinwithapple/communicating-using-the-private-email-relay-service) and check delivery to hidden addresses.

On the configured origin GET /api/v1/auth/social returns only the enabled provider names. Check consent, cancellation, a new trial and a second sign-in for each enabled client using a designated test account. Check Apple with Hide My Email and Microsoft with both account types. Removing a provider's settings hides it. Email continues to work independently. Keep the additive identity table during code rollback.

## What identifies an account

The redirect uses one-time state and nonce. Google and Microsoft also use PKCE. The browser tab holds one random secret. The callback delivers a separate one-use receipt in the URL fragment. Both are required by the finish request. Provider tokens are verified on the server and discarded. The database stores a digest of the provider subject scoped by issuer, the user and organisation, and a digest of the linked mailbox.

For [verified Gmail and hosted Google Workspace addresses](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), the server accepts the signed Google mailbox proof from either page. The first link checks the same active staff, prior sign-in and unique mailbox requirements as an email code. A snapshot binds the callback to the account, organisation and password at that point. A different Google identity cannot overwrite an existing link. A new verified Google or Apple address goes straight to business setup. Only the explicit trial submission provisions the account.

For an unlinked Apple identity on an existing account, an external or unverified Google mailbox, or a [Microsoft email suggestion](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference), the browser automatically requests a code when the provider supplies an address. Otherwise it asks for the email first. The user can go back and choose a different method. Later logins use the linked provider subject. Recovery and account email changes remove links.

Email codes are six digits and last ten minutes. The browser also needs the matching challenge. Resending is limited to once a minute per address, with five tries per fifteen minutes across devices. A code is separate from invitation, password reset and password-based registration codes. Configure a shared cache with locks and a working transactional mail queue. If sending fails, retry or use a password. Never use a mail outage as mailbox proof.

Codes sign in one active staff identity that has previously signed in. Ambiguous staff addresses, pending invitations, disabled staff and platform operators cannot use them. A member account remains separate. New users confirm business details and receive the existing trial and billing checks. Billing and the local store require a password hash, so a new passwordless trial uses a random undisclosed secret. The usual password reset lets the user choose a password later.

## Checks

Use the pinned PHP build. Run php artisan view:clear followed by php artisan test tests/Feature/Auth/ on SQLite and an isolated migrated PostgreSQL test database. The web tests use temporary signing keys and fake HTTP responses. From frontend run npx tsc -b, npx vitest run and node e2e/web-sign-in.mjs. Set E2E_BUILT=1 for the production bundle. The browser fixture runs locally with simulated API responses. The provider marks are local copies from SVGL ([Google](https://svgl.app/library/google.svg), [Apple](https://svgl.app/library/apple.svg), [Microsoft](https://svgl.app/library/microsoft.svg)).

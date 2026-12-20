# 12 — Auth & Security Design

Status: design (pre-implementation). Normative for auth, sessions, MFA, SSO, passkeys, and
security/privacy behavior. API surface: `proto/chat/v1/chat.proto` (`AuthService`,
`SessionService`); transport/limits: docs/02, docs/10; tests: docs/09; infra: docs/01, docs/03, docs/07;
project-management permissions/audit (implemented v1, PM0–PM1 scope as built): docs/13 §4, §8, §11.

Locked decisions: **no JWT**, **opaque hashed session tokens** (`ct1_...`), ConnectRPC + protobuf
over HTTP/2 for RPCs, **Centrifugo** binary Protobuf protocol with raw proto-encoded `events.proto`
payloads for realtime (connection/channel authz checked by core via proxy mode or short-lived
Centrifugo credential — not a user session JWT), email/password + passkeys (WebAuthn) + SSO (OIDC) +
MFA authenticator app (TOTP) with recovery codes and step-up. Postgres/ParadeDB is metadata truth;
WAL is message truth; Kvrocks is ephemeral/derived cache; Centrifugo state is ephemeral transport
state; Mailpit is dev SMTP.

## 1. Threat model

Assumed attacker capabilities: unauthenticated internet client; credential-stuffing botnet; phished
password/TOTP code; stolen browser storage (XSS) or device; malicious OIDC redirect; network attacker
without TLS; curious operator/log reader; abusive authenticated user.

| Threat | Mitigation |
|---|---|
| Password DB leak | Argon2id (64 MiB, t=3, p=2, 16-byte salt, 32-byte key) + per-user rehash on upgrade; never log passwords; breach HIBP-style check post-v1 (open question) |
| Credential stuffing / brute force | IP + account + (IP,account) token-bucket limits (docs/10 §3.7), per-account failure backoff, generic `invalid_credentials`, dummy Argon2 verify for unknown emails (timing equalization) |
| Account enumeration | Register/resend/reset always return empty success; login/OIDC/unlink errors generic; uniform timing; no distinct "unknown email" errors; same response whether email exists |
| Session token theft | 256-bit random token, only SHA-256 hash stored, bearer over TLS only, redaction in logs, rotation on refresh with 60 s grace, session listing/revoke, revocation disconnects live Centrifugo connections immediately, never in URLs |
| XSS → token theft (web) | Strict CSP, no third-party scripts, plain-text rendering + sanitized Markdown, token in memory + IndexedDB scoped to origin, short refresh cycle; HttpOnly-cookie mode is a documented later option (not v1) |
| CSRF / login CSRF | API uses `Authorization: Bearer` header, no session cookies; OIDC browser redirect handshake binds server-side state to a short-lived HttpOnly `SameSite=Lax` state cookie (cleared at callback); link intent bound to authenticated session ticket |
| Phishing of passkeys | WebAuthn is origin-bound; RP ID = production hostname; never ask for codes/passwords on untrusted origins; origin allowlist enforced |
| Replayed TOTP / recovery code | TOTP per-user monotonic `last_used_step` (accept T-1,T,T+1 only); recovery codes single-use atomic consume; MFA challenge token single-use, 5 min, ≤5 attempts |
| OIDC code injection / mix-up / nonce replay | PKCE S256 always (server-side verifier in Kvrocks), random state + nonce (10 min TTL, single-use), exact issuer/audience check, JWKS signature verification, `azp` check, ±60 s clock skew |
| OIDC malicious/compromised provider | Only configured providers; auto-link by verified email only when IdP asserts `email_verified=true` **and** existing account email verified; unverified collision requires login-then-link; `sub` is the only stable key |
| WebAuthn clone / replay | Challenge single-use (Kvrocks, 5 min), RP ID + origin check in library, UV required, sign counter checked when both old/new > 0, backup flags recorded |
| Password reset email interception | 30 min single-use hashed token, no auto-login, revokes all sessions, generic response; reset never bypasses active TOTP |
| TLS / MITM | HTTPS/WSS only, HSTS, TLS-terminating edge → core on loopback/private network; secure headers |
| Logs / PII leakage | Redacted structured logs (`authorization`, cookies, tokens, emails, codes, IdP payloads never logged); audit table minimal; IP stored only on session row + truncated in audit, retention-bound |
| DDoS / abuse | Edge IP limits, per-session/core buckets in Kvrocks, body/channel caps, Centrifugo configured connection/queue/history limits, Argon2 concurrency semaphore (max `GOMAXPROCS` hashes; excess → `resource_exhausted/overloaded`) |
| OAuth/OIDC secret leak | Client secrets only in core env/config; never shipped to clients; state/OIDC payloads in Kvrocks with short TTL |
| PM private-project/cross-workspace data leak (implemented v1, docs/13) | Single server-side visibility+role resolver used by every PM read/write/search/sync/link resolve/channel auth; private projects return `not_found` to non-members (never `permission_denied`); task links store ids only and resolve live; `UserEvent{ProjectAccessChanged}` + channel revalidation revoke access ≤60 s; RBAC leak matrix tests |
| PM malicious content/abuse (implemented v1, docs/13) | Task/comment Markdown sanitized via docs/04 §1.7 pipeline; external task links `https` only, core never fetches (no SSRF/unfurl), `rel=noopener noreferrer`; task/comment text never logged; PM rate limits + member/project/attachment/link caps (docs/10 §3.7, §3.13); in-app notification dedupe/actor exclusion prevents notification spam |

Out of scope v1: SMS/email OTP MFA, enterprise SAML/SCIM, domain-based SSO enforcement, WebAuthn
attestation policy, admin break-glass, E2E encryption, account email change (see open questions).

## 2. Identities, credentials, sessions

### 2.1 User + credential model

- `users` row has unique verified-or-not `email` (normalized: trim, lowercase; 3–254 bytes, RFC
  subset; unique case-insensitively). `email_verified_at` nullable.
- Credentials are separate rows: `password_credentials`, `passkeys`, `identities` (OIDC), plus
  `totp_credentials` and `recovery_codes`. A user may have any subset, but **must always retain at
  least one** login factor: add/remove operations reject removing the last one
  (`failed_precondition/last_auth_method`).
- New accounts: email+password registration requires email verification before login; OIDC
  registration trusts `email_verified` from the IdP; passkey can be added after login (or during
  post-registration). No anonymous accounts.
- Account linking: e-mail+password account can add passkeys and OIDC identities (authenticated,
  step-up); OIDC-only account can add passkey/password later. Auto-link on OIDC first login uses the
  verified-email rule in §5.

### 2.2 Session token

- Format `ct1_` + base64url-no-padding(32 random bytes from `crypto/rand`) = 47 chars.
- Postgres `sessions` is truth: `id, user_id, token_hash (bytea UNIQUE, SHA-256 raw), device_id,
  device_name, auth_method, mfa_verified, step_up_at, created_at, expires_at, last_used_at,
  revoked_at, superseded_at, user_agent, ip`. Raw token never stored or logged.
- TTL: 30 days sliding (refresh), absolute cap 90 days from `created_at` → re-login required
  (`session_expired`). Max 10 active sessions/user; 11th login revokes oldest by `last_used_at`.
- Refresh (`SessionService.RefreshSession`): authenticated call returns new token +
  `expires_at`; old token stays valid 60 s grace (`superseded_at`) for in-flight calls/realtime
  reconnects, then rejected. Both hashes written atomically (new insert/update + old mark). Rotation
  keeps session id, `created_at`, `step_up_at`.
- Logout revokes current session immediately; `LogoutAll` revokes all sessions of the user. Revoking
  a session: Postgres update first, then Kvrocks delete + revocation tombstone, then core publishes
  best-effort `UserEvent{SESSION_REVOKED}` on the user's Centrifugo channel and disconnects that
  session's Centrifugo connections via the server API (verify exact disconnect call at pin);
  periodic revalidation catches missed disconnects. `ListSessions`/`RevokeSession` expose
  device/session management.
- Auth failures map to `unauthenticated` with `ErrorInfo.reason` ∈ `invalid_token`,
  `session_expired`, `session_revoked`. Clients clear local token only on `invalid_token` /
  `session_revoked`, not on network errors.

### 2.3 Session cache + ceremonies in Kvrocks

Kvrocks (`chat:*` key prefixes, auth password, single logical DB per env) holds derived/ephemeral
state; loss is always recoverable (Postgres/WAL truth) or acceptable (short-lived limits/ceremonies):

| Key | Value / TTL | Notes |
|---|---|---|
| `chat:sess:tok:<sha256hex>` | session record JSON: `user_id, session_id, expires_at, revoked, auth_method, mfa_verified, step_up_at`; TTL = min(expires_at, now+30d) | Read-through on miss from Postgres; write-through on login/refresh/step-up/logout; no negative cache required |
| `chat:sess:rev:<session_id>` | `"1"`, TTL = original expiry − now | Checked before cache accept; prevents stale cache after revoke |
| `chat:sess:grace:<oldhash>` | session id, TTL 60 s | Refresh grace; after TTL fall back to Postgres `superseded_at` window |
| `chat:sess:user:<user_id>` | set of session ids, TTL = max session expiry | Advisory for listing; Postgres is truth |
| `chat:rl:<scope>:<id>` | token-bucket counters, TTL = window | Rate limits (§8, docs/10 §3.7); loss resets counters (fail-safe: in-process fallback bucket) |
| `chat:ceremony:<id>` | ceremony JSON (WebAuthn challenge/type/user/expiry; OIDC state/nonce/verifier/intent/redirect; TOTP enrollment secret ref; MFA challenge hash/attempts; auth code hash), TTL 5–10 min, single-use `DEL` | Never reusable; consumed atomically; device/user-bound |
| `chat:room:hot:<room_id>` | cached recent `last_seq` + ring of last N events (proto bytes); TTL/LRU | Warm-restart/read cache only; core WAL+snapshot truth; eviction safe |

Ephemeral presence and connection/subscription registries are **not** stored in Kvrocks: Centrifugo owns connections, channels, presence and short channel history (memory engine v1); its server API is internal-only (authz proxy/checks call core).

Eviction/persistence: `maxmemory 512mb` (config), policy `volatile-lru` (all keys have TTL);
`appendonly yes` + `appendfsync everysec` and RDB snapshots for faster warm start, but **no data in
Kvrocks is truth**. If Kvrocks is down: sessions fall back to Postgres (slower), rate limits use
in-process token buckets per node, ceremonies fail closed (`unavailable`), existing Centrifugo
connections continue (new channel authorization fails closed unless Postgres membership/session
checks can serve it). Health degrades `/readyz` to 503 when Kvrocks is unreachable (it is required
for auth ceremonies) — see docs/01 §5.

## 3. Email + password

### 3.1 Registration

1. Client validates local rules (docs/10 §3.1) and calls `AuthService.RegisterEmail{email, password,
   handle, display_name}` over Connect (protobuf; HTTPS).
2. Core normalizes email; validates password length **12–128 bytes UTF-8** (no composition rules,
   no silent truncation, max enforced before hashing), handle/display rules; checks Argon2
   semaphore (excess → `resource_exhausted/overloaded`, retryable).
3. If email already exists: compute nothing new, still send an "account exists / sign in" email
   (rate-limited) and return empty success. If new: hash password with Argon2id
   (`time=3, memory=64 MiB, threads=2, keyLen=32`, salt 16 random bytes, PHC-encoded string with
   params), transaction inserts `users` (unverified), `password_credentials`, and creates a
   verification token: 32 random bytes base64url, **only SHA-256 hash stored** in
   `email_tokens(token_hash, user_id, purpose='verify_email', expires_at=now+24h, used_at)`,
   single-use. Send verification email (link `{APP_PUBLIC_URL}/verify-email#token=...`, fragment so
   token is not in server logs/referrers; no account details). Response is always `{}` (200) so
   registration cannot enumerate accounts; SMTP send is async with bounded retries.
4. Login is blocked for unverified email with `failed_precondition/email_not_verified`
   (`ErrorInfo.action="verify_email"`), only after a **valid** password check so it does not leak
   account existence. Resend (`ResendVerificationEmail`) always returns `{}` and is rate-limited.

`VerifyEmail{token}`: hash token, `UPDATE ... SET used_at=now() WHERE token_hash=$1 AND
purpose='verify_email' AND used_at IS NULL AND expires_at>now() RETURNING user_id`; success sets
`users.email_verified_at`, invalid/expired/reused → `invalid_argument/invalid_token` (generic).
`ResendVerificationEmail` invalidates previous unused token and issues a fresh one (same TTL).

### 3.2 Login

1. `LoginEmail{email, password, device_id, device_name}`. Per-IP and per-email/per-account limits
   apply before hashing.
2. Look up user by email. Always run one Argon2id verify: real credential hash if present; otherwise
   a fixed dummy hash (same params) to equalize timing.
3. On wrong password / unknown email / no password credential → `unauthenticated/invalid_credentials`
   (single generic message). Increment failure counters: per-account failure window in Kvrocks
   (`chat:rl:login:acct:<sha256(email)>`) — **5 failures / 15 min → exponential delay 1s,2s,4s..., cap
   30s returned as `retry_after_ms`**; IP bucket 10/min burst 5 → `resource_exhausted/rate_limited`.
   Do not disclose whether an account exists or is locked.
4. If password correct and `email_verified_at` null → `failed_precondition/email_not_verified`.
5. If TOTP confirmed: create MFA challenge in Kvrocks (`chat:ceremony:<id>`, 5 min, ≤5 attempts,
   bound to `device_id`), return `AuthResult.mfa = MfaChallenge{challenge_token, methods:[TOTP,
   RECOVERY_CODE]}` — **no session token yet**.
6. Otherwise create session (§2.2), return `SessionGrant` (`mfa_verified=false`,
   `email_verified=true`, `step_up_at=now`). Record audit event (no secrets). Passwords are rehashed
   on successful login if stored params < current policy.

### 3.3 Password change + reset

- `ChangePassword{current_password, new_password}` (authenticated + step-up): verifies current
  password (always, even if passkeys exist), validates new password, rehashes; revokes all other
  sessions (current session kept), sends security notice email.
- `RequestPasswordReset{email}` always returns `{}`. If account exists with a password credential:
  create reset token (`ctp1_` prefix, `purpose='reset_password'`, 32 random bytes, hash stored, **TTL 30 min**,
  single-use; only one active token per user — new request invalidates old), email link
  `{APP_PUBLIC_URL}/reset-password#token=...&email=...` (generic template, no account existence
  confirmation). Rate limits: 3/15 min per email, 10/hour per IP.
- `ResetPassword{token, new_password}`: atomically consume token (hash lookup, unexpired, unused),
  validate new password, update Argon2id hash, revoke **all** sessions + bump `session_epoch`
  (defense in depth so stale Kvrocks entries are ignored), send security notice. Does not log the
  user in; does not disable/ bypass TOTP. Invalid/expired/reused token → generic
  `invalid_argument/invalid_token` (identical for unknown/expired/reused).

## 4. Passkeys (WebAuthn)

Library: `github.com/go-webauthn/webauthn` (server ceremonies; never hand-roll attestation/assertion
verification). Browser/client uses native WebAuthn (`navigator.credentials`; platform authenticator
or security key; syncable passkeys supported).

Configuration: `WEBAUTHN_RP_ID` = exact hostname (e.g. `chat.example.com`; dev `localhost`),
`WEBAUTHN_RP_ORIGINS` allowlist (`https://chat.example.com`, dev `http://localhost:5173`),
`WEBAUTHN_RP_NAME="Chat"`. WebAuthn requires a **secure context**: HTTPS in production, localhost
(or 127.0.0.1) only for dev; passkeys are unavailable on plain-HTTP non-localhost origins (UI hides
the option and shows why). Platform support detection (`PublicKeyCredential.isUserVerifyingPlatform
AuthenticatorAvailable`, conditional UI) is client-side UX only; server remains authoritative.

Ceremonies: `Begin*` generates options + stores `chat:ceremony:<id>` (challenge, type
`registration|assertion|step_up`, user/session binding, expiry 5 min); `Finish*` consumes once,
verifies with the library (challenge, origin, RP ID hash, UV flag, signatures), then applies state.
Limits: max 10 passkeys/user, credential id 1–1024 bytes, user verification **required**
(`userVerification: "required"`), attestation `"none"` (no attestation trust policy v1; AAGUID
stored for display), resident/discoverable key preferred for login, `excludeCredentials` lists the
user's existing credentials.

- **Register** (`BeginPasskeyRegistration` auth + step-up → options with `user.id` = random 16-byte
  user handle, name/displayName, `excludeCredentials`; `FinishPasskeyRegistration`) stores `passkeys
  (id, user_id, credential_id UNIQUE, public_key, sign_count, transports, aaguid, backup_eligible,
  backup_state, name, created_at, last_used_at, cloned_warning_at)`. Duplicate credential id →
  `already_exists/passkey_exists`. `name` optional label (UI edit later). Requires an existing
  authenticated session (post-login; or post-email-verification).
- **Login** (`BeginPasskeyAssertion{purpose=LOGIN}`, public): options with empty `allowCredentials`
  for discoverable credentials (usernameless login) and UV required; `FinishPasskeyAssertion`
  resolves the credential, verifies assertion, updates `sign_count` and `last_used_at`, checks:
  - counter: if stored > 0 and new > 0 and new <= stored → reject with `unauthenticated/
    passkey_counter_invalid`, set `cloned_warning_at`, audit alert (possible clone). Authenticators
    that always report 0 or synced passkeys with backup flags are allowed (record flags, no reject).
  - UV must be true; user must be active/not deleted; email ownership not required for passkey
    login after registration.
  - TOTP (if enabled): passkey with UV counts as **both** factors (single-step login,
    `mfa_verified=true`) — passkeys are possession + local verification. If product wants stricter
    policy, TOTP challenge can still be required; v1: passkey satisfies MFA.
  - Returns `PasskeyAssertionResult.auth = SessionGrant{token, expires_at, user, auth_method=PASSKEY,
    mfa_verified=true, step_up_at=now}`; new session for the `device_id`/`device_name` supplied in
    `BeginPasskeyAssertionRequest` (LOGIN only; stored with the ceremony entry).
- **Step-up** (`BeginPasskeyAssertion{purpose=STEP_UP}` auth; options with user's
  `allowCredentials`; finish returns `PasskeyAssertionResult.step_up` and updates `step_up_at`).
- **List/Delete** (`ListPasskeys`, `DeletePasskey` auth + step-up for delete): cannot delete the
  user's last auth method (`failed_precondition/last_auth_method`); deleting triggers security notice.
- **Recovery**: losing one passkey → use another passkey/password/OIDC and delete stale credential;
  losing the only passkey → password + email reset or OIDC login (if configured) still works; if no
  other method exists, account is unrecoverable by design (support/manual recovery out of scope v1) —
  UI warns before adding first/only passkey and prompts to add a backup passkey.

## 5. SSO via OIDC

Generic providers configured server-side (`OIDC_PROVIDERS` list: `id`, `display_name`, `issuer`,
`client_id`, `client_secret_env`, `scopes` default `openid email profile`, optional discovery URL).
OIDC discovery via `{issuer}/.well-known/openid-configuration` (`coreos/go-oidc/v3` + `x/oauth2`);
provider metadata/JWKS cached in memory (TTL 1 h, refresh on unknown `kid`). Generic OIDC only —
GitHub OAuth2 (not OIDC) needs an OIDC facade/separate provider decision (open question).
`ListOidcProviders` returns enabled providers for login buttons.

Endpoints (HTTPS, on core, no session cookies):
- `GET /auth/oidc/{provider}/start?intent=login|link&redirect_uri=<allowlisted>`
- `GET /auth/oidc/{provider}/callback?code=...&state=...&error=...`
- `BeginOidcLink{provider_id}` (auth + step-up) returns `start_url` for the link intent.

Flow (Authorization Code + PKCE S256, server-side client):
1. Start validates provider + redirect: web: `redirect_uri` must be same-origin allowlisted app
   callback path (default `/auth/callback`); native: loopback `http://127.0.0.1:<port>/callback`
   (validated loopback, any port; no custom schemes v1). Link intent: authenticated session, step-up
   checked, creates one-time `link_ticket` bound to `user_id+session_id` (5 min, Kvrocks) and start
   URL includes it.
2. Core generates `state` (32 random bytes), `nonce` (32 random bytes), `code_verifier` (PKCE,
   43–128 chars), stores `chat:ceremony:<state_hash>` = `{provider, nonce, code_verifier, intent,
   redirect_uri, link_user_id?, expires_at=now+10m}`, sets short-lived HttpOnly `SameSite=Lax;
   Secure` cookie `chat_oidc_state=<state>` (Path=/auth/oidc; Max-Age=600), then 302s to IdP
   authorize URL with `response_type=code`, `client_id`, `redirect_uri={APP_PUBLIC_URL}/auth/oidc/
   {provider}/callback`, `scope`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`.
3. IdP authenticates user (SSO/password/etc. at IdP — not our concern) and redirects to callback.
4. Callback: requires cookie state == query state (CSRF/login-CSRF defense); consumes ceremony
   entry once (missing/expired/replayed → generic redirect error); on `error=` param → generic
   failure; exchanges `code` + `code_verifier` at token endpoint (no client secret in URL); validates
   ID token: signature via JWKS, `iss` exact match, `aud` contains `client_id` (`azp` == client_id
   when present), `exp`/`iat` with ±60 s skew, `nonce` equals stored nonce, `sub` non-empty. Reads
   `email`, `email_verified`, `name`, `picture` claims. Never trusts `userinfo` email verification
   without ID token claim.
5. Identity resolution:
   - existing `identities(provider, subject)` → that user (update email/name snapshot if verified);
   - link intent → attach identity to `link_user_id` (must not already belong to another user →
     `already_exists/identity_linked_elsewhere`);
   - login intent, no identity: if IdP `email_verified=true` and `users.email` matches an existing
     user with `email_verified_at IS NOT NULL` → auto-link identity to that user; if email matches an
     existing **unverified** account → fail with `oidc_link_required` (user must register/login
     first then link in settings); if no user → create user (handle derived from email local part or
     `user_<random>`, collision suffix; `display_name` from claim/name; email verified per IdP;
     `email_verified_at` set only if IdP asserted true).
6. Issue one-time auth code: `cta_` + base64url(32 random bytes); store only SHA-256 hash in Kvrocks
   `chat:authcode:<hash>` = `{user_id, provider, subject, auth_method=OIDC, email_verified, expires_at=
   now+60s, redirect_origin}`; 302 to `redirect_uri#code=cta_...` (web same-origin callback; native
   loopback receives code in query). Link intent: identity linked, redirect to app settings with
   `#linked=ok`, no session issued.
7. Client exchanges `AuthService.ExchangeAuthCode{code, device_id, device_name}` once (hash lookup +
   atomic delete; expired/reused → `unauthenticated/invalid_grant`). Creates session with
   `auth_method=OIDC`, `mfa_verified=false` (IdP MFA is IdP's policy; our TOTP still applies if
   enrolled — see §6), returns `SessionGrant`. If user has TOTP enabled, return `AuthResult.mfa`
   challenge instead of a session.

No ID token is accepted as an API credential, no JWT session, no implicit/hybrid flows, no
client-side token exchange. States/ceremonies are short-lived and single-use; client secrets never
leave the core. `UnlinkOidcIdentity` (auth + step-up) removes identity unless it is the last auth
method.

## 6. MFA: TOTP authenticator + recovery codes + step-up

TOTP RFC 6238/4226: HMAC-SHA1, 6 digits, **30 s step**, 160-bit random secret (base32), accepted
window ±1 step (T-1, T, T+1); issuer `Chat`, account label = user email. Server clock sync
required (NTP). Secret encrypted at rest with AES-256-GCM (`MFA_ENC_KEY` 32 bytes from env/secret
manager, key id versioned; dev key generated/documented). Never log secrets/codes/otpauth URIs.

- **Enrollment** (authenticated + step-up required to avoid session-hijack lockout):
  1. `BeginTotpEnrollment` → generate secret, store pending `chat:ceremony:<id>` (secret encrypted?
     pending secret kept encrypted in Kvrocks with TTL 10 min, bound to user+session), return
     `otpauth_uri` + `secret_base32` + `ceremony_id`. UI shows QR + manual key.
  2. `ConfirmTotpEnrollment{ceremony_id, code}`: verify code against pending secret with ±1 window
     and set `last_used_step`; create `totp_credentials(user_id PK, secret_ciphertext, key_version,
     confirmed_at, last_used_step)`. Generate **10 recovery codes** (`ctr1_` + 16 base32 chars (10 random
     bytes, ~80 bits entropy) formatted `XXXX-XXXX-XXXX-XXXX`); store only SHA-256 hashes in `recovery_codes
     (user_id, code_hash UNIQUE, created_at, used_at)`. Return codes **once** (UI requires "I saved
     these" confirmation). Enabling TOTP revokes all other sessions and sends a security notice.
  3. Failure: invalid code → `invalid_argument/invalid_code` (≤5 attempts per ceremony then destroy,
     rate-limited).
- **Login challenge**: when TOTP is confirmed, password/passkey? (passkey satisfies MFA by default;
  OIDC/password require TOTP) → `MfaChallenge`. `CompleteMfa{challenge_token, method, code}`:
  - challenge single-use after success; max 5 failures then invalidated (`failed_precondition/
    mfa_challenge_expired`); TOTP attempt limit 5/5 min per user + per IP regardless of challenge.
  - TOTP: decrypt secret, compute window; code valid only if matched step > `last_used_step`;
    atomically update `last_used_step` (prevents replay); wrong/expired step → generic
    `invalid_argument/invalid_code`.
  - Recovery code: normalize (trim, uppercase, strip dashes), hash SHA-256, atomic
    `UPDATE recovery_codes SET used_at=now() WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL
    RETURNING ...`; zero rows → same generic error; success warns if remaining ≤2; codes never
    usable twice; `RegenerateRecoveryCodes` replaces all 10 (step-up + TOTP/recovery proof).
  - Success: create session `mfa_verified=true`, `step_up_at=now`; audit event.
- **Step-up**: session field `step_up_at`; fresh-auth window **5 min** (`step_up_max_age_s=300`).
  Sensitive mutations require `now - step_up_at <= 300s`, else `failed_precondition/step_up_required`
  (`ErrorInfo{field, step_up_max_age_s:300, action:"reauth"}`). Step-up resets by:
  `StepUp{proof}` (TOTP or recovery code; password only when TOTP is not enabled) or passkey
  assertion `purpose=STEP_UP` (UV). When TOTP is enabled a password proof alone is rejected
  (`failed_precondition/step_up_required`; prevents password-only escalation). New login/refresh
  keeps `step_up_at`; MFA completion sets it. Sensitive ops: `ChangePassword`, passkey
  begin-register/delete, `BeginOidcLink`/`UnlinkOidcIdentity`, `BeginTotpEnrollment`/`DisableTotp`/
  `RegenerateRecoveryCodes`, enabling/disabling MFA. (`RevokeSession`, `Logout`, `LogoutAll` only
  require a valid session; logout is already available to a hijacker and revocation is not a
  privilege escalation.)
- **Disable TOTP** (`DisableTotp`, auth + step-up, proof TOTP or recovery code): deletes TOTP +
  recovery codes, revokes other sessions, security notice email. `GetMfaStatus` reports enabled +
  remaining recovery codes + step-up expiry.
- **Fallback**: recovery codes are the only MFA bypass; password reset does **not** clear MFA;
  support cannot bypass MFA in v1 (documented).

## 7. Auth state machine

```mermaid
stateDiagram-v2
  [*] --> Anonymous
  Anonymous --> RegisteredUnverified: RegisterEmail (always success)
  RegisteredUnverified --> Verified: VerifyEmail(token)
  RegisteredUnverified --> RegisteredUnverified: ResendVerificationEmail (generic)
  Anonymous --> PasswordChecked: LoginEmail(email, pass ok)
  PasswordChecked --> MfaPending: TOTP enabled -> MfaChallenge
  PasswordChecked --> Authenticated: no TOTP -> SessionGrant
  MfaPending --> Authenticated: CompleteMfa(TOTP|recovery)
  MfaPending --> Anonymous: expired / >5 failures / expired
  Anonymous --> OidcPending: /auth/oidc/{p}/start (state cookie + PKCE + nonce)
  OidcPending --> CodeIssued: callback validated -> one-time cta_ code
  CodeIssued --> MfaPending: ExchangeAuthCode + TOTP enabled
  CodeIssued --> Authenticated: ExchangeAuthCode
  Anonymous --> PasskeyCeremony: BeginPasskeyAssertion(LOGIN)
  PasskeyCeremony --> Authenticated: FinishPasskeyAssertion(ok, UV, counter)
  Authenticated --> Authenticated: RefreshSession (rotate, 60s grace)
  Authenticated --> StepUpFresh: StepUp / Passkey(STEP_UP) / re-login
  StepUpFresh --> Authenticated: window expires (5 min)
  Authenticated --> Revoked: Logout / RevokeSession / reset password / LogoutAll
  Revoked --> Anonymous: token rejected, realtime connections disconnected
```

Flows (sequence-level) are in docs/06 §2 (email/passkey/OIDC/TOTP); data tables in docs/03 §2.

## 8. Rate limits, errors, enumeration safety

All auth HTTP/RPC errors use generic reasons: `invalid_credentials`, `invalid_code`, `invalid_token`,
`invalid_grant`, `oidc_provider_unavailable`, `ceremony_expired`, `rate_limited`, `overloaded`,
`step_up_required`, `email_not_verified`, `last_auth_method`, `passkey_exists`,
`identity_linked_elsewhere`, `oidc_link_required`, `mfa_challenge_expired`, `passkey_counter_invalid`. Never reveal whether an email/handle/passkey exists
except to an authenticated owner of that data. Exact limits: docs/10 §3.1 + §3.7 (passwords,
TOTP attempts, recovery codes, passkey count, ceremony/state/nonce TTLs, session caps, email token
TTLs, password reset, rate-limit buckets). Auth RPCs return the same generic error shape/status for unknown/known identifiers; OIDC
callback failures redirect to `#error=oidc_failed`; rate-limit buckets for email-scoped actions are
keyed by hash(email) so existing and unknown emails behave identically; `retry_after_ms` only on
`resource_exhausted`.

Cookies: only short-lived OIDC state cookie (HttpOnly, Secure, SameSite=Lax, Path=/auth/oidc, 10 min).
CORS: allowlisted web origins; `Authorization` header allowed; no `Access-Control-Allow-Credentials`
needed for API (bearer). Security headers on auth pages: HSTS, `Referrer-Policy: no-referrer`,
`X-Content-Type-Options: nosniff`, strict CSP, `Cache-Control: no-store`.

## 9. Privacy, audit, email, secrets

- Data minimization: store email, display name, handle, avatar URL, OIDC issuer+subject, credential
  public keys, encrypted TOTP secret, hashed tokens. No plaintext passwords/tokens/secrets. TOTP
  secret encrypted; recovery codes hashed. PII retention: sessions pruned after expiry; audit rows
  90 days; verification/reset tokens 24 h/30 min; unused tokens purged; account deletion (post-v1
  RPC) removes credentials/identities/sessions/tokens and anonymizes messages per docs/03 §6; PM rows
  anonymize author/actor/assignee references, unassign tasks, and delete personal notifications/watchers
  (docs/13 §8.4).
- Audit (`auth_audit` table, minimal): register, email_verified, login_success/failure (no
  email/password), mfa_challenge, mfa_success/failure, step_up, passkey_added/removed,
  totp_enabled/disabled, recovery_codes_regenerated/used, oidc_linked/unlinked, password_changed/
  reset, session_revoked. Fields: id, user_id (nullable), session_id, event, ip_prefix, created_at;
  never tokens/codes/secrets. Logs are structured `slog` with request id; redact
  `authorization`, `cookie`, `set-cookie`, `code`, `token`, `password`, `secret`, `otpauth_uri`.
- Verification/reset/security emails sent through SMTP adapter: dev = Mailpit (`smtp:1025`, web UI
  `:8025`; docs/01); prod = operator SMTP (`SMTP_HOST/PORT/USER/PASS/TLS`, `MAIL_FROM`). Generic
  templates, no sensitive data beyond the single-use link/token; links point to `APP_PUBLIC_URL`;
  send failures logged (no token), resend rate-limited; no HTML tracking pixels.
- Secrets: `MFA_ENC_KEY` (32 bytes hex/base64), OIDC client secrets, KVROCKS_PASSWORD, S3 creds,
  `MAIL_*` from env/secret manager; dev defaults only in local compose with explicit `DEV` marker.
- PM audit (`pm_audit`, implemented v1; docs/13 §4, §8.3; retention sweep job deferred): workspace-scoped, 90-day
  retention, readable by workspace owner/admin only. Events: `project_created`, `project_deleted`,
  `project_visibility_changed`, `project_archived`/`unarchived`, `member_added`/`member_role_changed`/
  `member_removed`, `task_deleted`, `comment_deleted_by_moderator`; fields: id, workspace_id,
  project_id, actor_id, event, target_type/id, ip_prefix, created_at; never task text/comment bodies;
  workspace admin actions on private projects are implicit-LEAD and always audited.

## 10. Auth UX states (theme-ready, accessible)

Screens/states implemented in `clients/web` against the real auth service (`src/data/api/remote-auth.ts`; routes `/login`, `/register`, `/verify-email`, `/reset-password`, `/auth/callback`; Security settings panel; seeded demo account `alex@example.com` / `demo-password`), with the deterministic mock auth backend kept for `VITE_CHAT_MODE=mock`. Semantic tokens only, no raw colors; all 10
web themes — Discord/Slack/Linear/Mono/Notebook × light/dark; Penpot artifact still has 8 until
Notebook expansion; keyboard/focus/ARIA; reduced motion:

- Sign in (email+password, passkey button/conditional UI, OIDC provider buttons from
  `ListOidcProviders`, links to register/reset), inline validation errors from `ErrorInfo.reason`,
  loading/disabled/online states, generic "email or password is incorrect", rate-limit countdown
  from `retry_after_ms` without revealing account existence.
- Register (email/password requirements + strength hint, handle, display name), success state
  "Check your email" (always same regardless of existing account), resend with cooldown.
- Verify email (loading/success/expired-request-new), password reset request + confirm (min
  password rules, success "Password updated — sign in", expired token flow).
- Passkey: unsupported-context explanation (non-HTTPS/non-localhost or no authenticator),
  registration prompt + naming, sign-in prompt, step-up prompt, passkey list with last used and
  remove confirm (blocked last-method state), warning to add a backup passkey.
- OIDC: redirecting state, callback error state (generic + retry), link success/conflict.
- MFA: TOTP 6-digit input (autocomplete `one-time-code`, paste support), recovery code mode
  switch, attempts-remaining warning, challenge-expired restart; enrollment QR + manual secret
  (copy button), confirm code, recovery codes reveal with mandatory save confirmation and
  "codes remaining" status; regenerate with confirm.
- Step-up modal: explains action requires recent verification, method picker (passkey/TOTP/
  recovery/password if no TOTP), expires-in window; on success resumes the pending action.
- Sessions: active session list (device, method, last used, current badge), revoke, logout all.
- Offline/slow/error: retry affordances, never fake success; errors use calm copy from reason
  mapping (docs/10 §4). Toasts are non-blocking; destructive actions confirm.

## 11. Project management permissions and audit (implemented v1, PM0–PM1 scope as built; docs/13 §4, §8)

PM reuses the existing authn/session model unchanged: every `ProjectService`, `SearchTasks`, and
`project:<project_id>` channel operation requires a valid opaque session and workspace membership.
Authorization is RBAC on two axes — workspace role (`owner`/`admin`/`member`) and project role
(`LEAD`/`EDITOR`/`VIEWER`) + project visibility (`WORKSPACE`/`PRIVATE`):

- `PRIVATE` projects are visible only to explicit project members and workspace owner/admin; all
  other callers get `not_found/project_not_found` on every path (Get/List/Search/Sync/link resolve/
  channel auth/notifications), never `permission_denied`, so existence is not leaked.
- `WORKSPACE` projects are readable by any workspace member (implicit read-only viewer); self-join as
  `EDITOR` is allowed (`JoinProject`); implicit viewers can watch tasks and receive notifications
  without gaining mutation rights.
- Workspace owner/admin act as implicit `LEAD` on all projects in their workspace (audited); the last
  `LEAD` of a project cannot be removed/demoted except by workspace admin (`failed_precondition/
  last_lead_required`).
- Task links and `Message.task_refs` never grant access: links store ids only and are resolved live
  against the caller's permissions (inaccessible → `{accessible:false}` / "Task unavailable", no
  title/snippet); external URLs are display-only, `https`-only, never fetched by core.
- Mentions (`@handle`) in task descriptions/comments notify only users who can view the project;
  unknown/inaccessible handles remain literal text (no enumeration).
- Attachments bound to tasks reuse the existing presigned upload pipeline (`purpose=5
  TASK_ATTACHMENT`), uploader ownership + READY checks, 15-minute presigned GETs, 25 MiB cap, and
  the task/project permission scope; unbinding returns the attachment to the unused-attachment sweep.
- PM mutations/reads emit structured logs with ids + request id only (no task/comment text); audit
  events are in `pm_audit` (§9) with no content. Full role matrix and edge cases: docs/13 §4, §8.3–8.4.

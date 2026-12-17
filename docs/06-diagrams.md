# 06 — Diagrams (ASCII + Mermaid)

Renders as Mermaid in GitHub/VS Code/Obsidian; ASCII versions are in each section for plain terminals.
Auth flows/details: docs/12. Realtime contract: docs/02 §7–§9.

## 1. System architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    WEB[Qwik web]
    DESK[Rune desktop]
    MOB[Swift mobile]
  end

  EDGE[Reverse proxy / TLS<br/>HTTP/2 h2c]

  subgraph core[Core Go stable / Zig extreme]
    API[ConnectRPC handler<br/>gRPC + Connect + gRPC-Web<br/>unary + Subscribe stream]
    AUTH[AuthService + OIDC HTTP<br/>password / passkey / TOTP]
    HUB[In-process realtime hub<br/>stream registry + queues]
    SESS[(Kvrocks session cache<br/>+ in-process LRU)]
    SHARD[Room shards x N<br/>single writer each]
    WAL[(WAL segments<br/>group commit fsync)]
    SNAP[(Snapshots)]
    HOT[(Hot room cache)]
    IDX[Search indexer<br/>async projection]
  end

  KV[(Kvrocks<br/>sessions, limits, presence,<br/>ceremonies, hot room state)]
  PG[(Postgres + ParadeDB<br/>metadata truth + pg_search)]
  S3[(RustFS / S3<br/>blobs)]
  CDN[CDN]
  MAIL[Mailpit dev / SMTP prod]

  WEB & DESK & MOB -->|HTTPS + HTTP/2| EDGE
  EDGE -->|HTTP/2| API
  EDGE -->|HTTPS| AUTH
  API --> SESS
  API --> HUB
  API --> SHARD
  AUTH --> KV
  AUTH --> PG
  AUTH --> MAIL
  SESS --> KV
  SESS --> PG
  SHARD --> HOT
  SHARD --> WAL
  SHARD -->|committed events| HUB
  HUB -->|stream frames| API
  WAL --> SNAP
  WAL --> IDX
  IDX -->|upsert BM25 index| PG
  API --> PG
  API --> S3
  WEB & DESK & MOB -->|presigned PUT/GET| S3
  S3 --> CDN
```

```
Clients ──one HTTP/2 channel (unary RPCs + Subscribe stream)──▶ Core ConnectRPC handler
  │                                                             ├─ auth interceptors ─▶ Kvrocks session cache ─▶ Postgres
  │                                                             ├─ AuthService/OIDC endpoints ─▶ Postgres, Kvrocks, SMTP
  │                                                             ├─ Room shards ─▶ WAL + snapshots ─▶ hot cache
  │                                                             ├─ committed events ─▶ in-process hub ─▶ stream queues ─▶ clients
  │                                                             └─ WAL tail ─▶ search indexer ─▶ Postgres/ParadeDB pg_search
  └──presigned HTTPS──▶ RustFS/S3 ──▶ CDN
Core ──SQL──▶ Postgres+ParadeDB (auth, rooms, memberships, reads, documents, forum projections, search_messages)
Core ──RESP──▶ Kvrocks (sessions, rate limits, presence, ceremonies, hot room cache) [derived, TTL-bound]
Core ──SMTP──▶ Mailpit (dev) / SMTP relay (prod)
```

## 2. Auth flows (see docs/12 for rules, limits, state machine)

### 2.1 Email/password register + verify + login (+ TOTP)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant Core as Core AuthService
  participant DB as Postgres
  participant KV as Kvrocks
  participant Mail as Mailpit/SMTP

  C->>Core: RegisterEmail(email, password, handle)
  Core->>Core: validate + Argon2id
  Core->>DB: insert user(unverified) + password credential + email_token(hash, 24h)
  Core->>Mail: verification email (link #token=...)
  Core-->>C: {} (always empty; no enumeration)
  C->>Core: VerifyEmail(token)
  Core->>DB: consume hash token -> set email_verified_at
  C->>Core: LoginEmail(email, password, device_id)
  Core->>DB: user? credential? (always run Argon2id verify, dummy for unknown)
  alt TOTP enabled
    Core->>KV: store MFA challenge (5 min, <=5 attempts)
    Core-->>C: AuthResult.mfa(challenge_token)
    C->>Core: CompleteMfa(challenge_token, TOTP or recovery code)
    Core->>DB: verify TOTP step > last_used_step / consume recovery code
  end
  Core->>DB: insert session(token_hash, auth_method, mfa_verified, step_up_at)
  Core->>KV: cache chat:sess:tok:<sha256>
  Core-->>C: SessionGrant{token: ct1_..., expires_at, user}
  C->>Core: GetMe (authorization: Bearer ct1_...)
  Core-->>C: User
```

### 2.2 Passkey register / login

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser/Client (WebAuthn API)
  participant Core as AuthService (go-webauthn)
  participant KV as Kvrocks

  Note over B,Core: Registration (authenticated + step-up)
  B->>Core: BeginPasskeyRegistration(name)
  Core->>KV: ceremony {challenge, user, expiry 5m}
  Core-->>B: ceremony_id + PublicKeyCredentialCreationOptions
  B->>B: navigator.credentials.create() (UV required)
  B->>Core: FinishPasskeyRegistration(ceremony_id, credential_json)
  Core->>KV: consume ceremony once
  Core->>Core: verify attestation/origin/RP ID/UV
  Core-->>B: PasskeyInfo (stored in Postgres)

  Note over B,Core: Login (discoverable credentials, UV)
  B->>Core: BeginPasskeyAssertion(LOGIN, device_id)
  Core->>KV: ceremony {challenge, empty allowCredentials, expiry 5m}
  Core-->>B: ceremony_id + PublicKeyCredentialRequestOptions
  B->>B: navigator.credentials.get()
  B->>Core: FinishPasskeyAssertion(ceremony_id, credential_json)
  Core->>KV: consume ceremony once
  Core->>Core: verify signature, RP ID/origin, UV, sign counter
  Core-->>B: PasskeyAssertionResult.auth = SessionGrant (mfa_verified=true)
```

### 2.3 SSO OIDC (Authorization Code + PKCE, system browser)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant B as System browser
  participant Core as Core /auth/oidc
  participant KV as Kvrocks
  participant IdP as OIDC IdP
  participant DB as Postgres

  C->>B: open /auth/oidc/{provider}/start (intent=login|link)
  B->>Core: GET start
  Core->>KV: state_hash -> {nonce, code_verifier, redirect_uri, intent, expiry 10m}
  Core-->>B: 302 to IdP authorize (PKCE S256, state, nonce) + state cookie
  B->>IdP: login + consent
  IdP-->>B: 302 /auth/oidc/{provider}/callback?code&state
  B->>Core: GET callback + state cookie
  Core->>KV: compare state cookie, consume ceremony once
  Core->>IdP: POST token endpoint (code + code_verifier)
  IdP-->>Core: ID token + access token
  Core->>Core: verify signature/JWKS, iss, aud, exp, nonce, azp
  Core->>DB: resolve identity(provider, sub) / create or link user
  Core->>KV: auth_code_hash -> {user, expiry 60s}
  Core-->>B: 302 /auth/callback#code=cta_... (web) or loopback ?code=cta_...
  B-->>C: deliver cta_ code
  C->>Core: ExchangeAuthCode(code, device_id) (Connect)
  Core->>KV: consume auth code once
  Core-->>C: AuthResult (SessionGrant or MfaChallenge)
```

### 2.4 Step-up for sensitive operations

```mermaid
sequenceDiagram
  autonumber
  participant U as Client UI
  participant Core as ConnectRPC
  participant KV as Kvrocks cache

  U->>Core: Sensitive RPC (e.g. DeletePasskey) with bearer token
  Core->>KV: session record (step_up_at)
  alt step_up_at within 5 min
    Core-->>U: execute mutation
  else stale
    Core-->>U: failed_precondition/step_up_required {step_up_max_age_s:300, action:"reauth"}
    U->>Core: BeginPasskeyAssertion(STEP_UP) -> Finish (UV) OR StepUp(TOTP/recovery/password if no TOTP)
    Core->>KV: update session step_up_at = now (TTL = session)
    Core-->>U: step_up_expires_at
    U->>Core: retry sensitive RPC
  end
```

## 3. Open realtime stream (same HTTP/2 channel as RPCs)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client sync engine
  participant Core as ConnectRPC handler
  participant Hub as In-process hub
  participant KV as Kvrocks
  participant DB as Postgres

  C->>Core: RealtimeService.Subscribe(rooms=[...]) + Bearer ct1_...
  Core->>KV: session lookup (read-through Postgres on miss)
  alt invalid/revoked
    Core-->>C: unauthenticated (stream rejected)
  else valid
    Core->>DB: validate membership for every room (cache -> DB)
    Core->>Hub: register stream (bounded queue 256, rooms, user)
    Core->>KV: presence ZADD chat:presence:room:<id>
    Core-->>C: StreamReady{stream_id, room_ids, server_timestamp_ms}
    C->>Core: GetHistory(after_seq=last_seq) / ListForumPosts / GetDocument (catch-up)
    Core-->>C: committed state
    loop live fan-out
      Hub-->>Core: RoomEvent / TypingEvent / UserEvent / PresenceEvent
      Core-->>C: SubscribeResponse frame (heartbeat every 20s idle)
    end
  end
  Note over C,Core: on 45s silence or error -> reconnect with backoff, re-Subscribe, catch-up
```

```
client (one HTTP/2 channel)                      core process
  │ unary RPCs ───────────────────────────────▶ Connect handler ─▶ shard writer ─▶ WAL
  │ Subscribe(rooms) ─────────────────────────▶ auth ─▶ hub.register(stream)
  │ ◀─ StreamReady + catch-up via reads ────────
  │ ◀─ RoomEvent/UserEvent/Typing/Presence ───── hub ◀─ committed events ◀─ shard writer
  │ ◀─ Heartbeat (20s) ─────────────────────────
  │ session revoked: stream ends aborted/session_revoked
```

## 4. Write pipeline — SendMessage

```mermaid
sequenceDiagram
  autonumber
  participant UI as Client UI
  participant SE as Sync engine
  participant RPC as Core RPC layer
  participant SH as Shard writer (room owner)
  participant WAL as WAL + fsync
  participant HOT as Hot cache
  participant HUB as In-process hub
  participant R as Other subscribed members

  UI->>SE: send(text) with client_message_id UUIDv7
  SE->>SE: insert optimistic message (pending)
  SE->>RPC: SendMessage(room, client_message_id, text)
  RPC->>RPC: auth interceptor: opaque token -> session
  RPC->>RPC: authz membership + rate/size limits
  RPC->>SH: enqueue (room_id)
  SH->>SH: dedupe client_message_id? -> return stored
  SH->>SH: assign room_seq, build LogRecord
  SH->>WAL: append frame + join group commit
  WAL-->>SH: fdatasync ok
  SH->>HOT: apply committed record
  SH-->>RPC: committed Message
  RPC-->>SE: ack Message
  SE->>UI: reconcile pending -> committed
  SH-->>HUB: enqueue RoomEvent(room_seq)
  HUB-->>R: stream frame RoomEvent message.created (non-blocking per-stream queue)
  R->>R: apply if contiguous else gap-fill GetHistory
```

ASCII pipeline:

```
client                   core                                                    subscribers
  │ optimistic UI          │
  ├─ SendMessage ─────────▶│ auth → authz → limits → shard queue
  │                        │   └ dedupe client_message_id
  │                        │   └ assign room_seq + shard_seq
  │                        │   └ WAL append ─ group commit ─ fdatasync
  │                        │   └ apply hot cache
  │◀─ ack Message ─────────┤   └ enqueue hub (in-process, non-blocking)
  │   reconcile by cmid    │                        └─ stream ─▶ apply by room_seq
  │                        │                                      gap → GetHistory
```

## 5. Group commit timeline

```mermaid
sequenceDiagram
  participant W as Shard writer
  participant Q as Waiter queue
  participant F as Segment fd

  W->>Q: r1 append (t=0.0ms)
  W->>Q: r2..r10 append
  Note over W: oldest waiter age < 2ms -> keep batching
  W->>Q: r4..r20 append (up to 2ms or 256 records)
  W->>F: write(2) all buffered frames
  W->>F: fdatasync()
  F-->>W: done (~0.3-2ms)
  W-->>Q: commit r1..r20 -> hot cache -> ack all waiters -> in-process hub fan-out
```

Effect: one fsync amortized across a batch; ack latency = batching delay (≤2ms) + write + fsync.

## 6. Realtime event / gap recovery

```mermaid
sequenceDiagram
  autonumber
  participant Hub as Core hub / stream
  participant C as Client sync engine
  participant Core as Core MessageService

  Hub-->>C: RoomEvent room_seq=8 (last_applied=5)
  C->>C: buffer seq 8; detect gap (need 6,7)
  C->>Core: GetHistory(room_id, after_seq=5, limit=50)
  Core-->>C: messages 6,7,8 (ascending)
  C->>C: apply 6,7; apply buffered 8; drop duplicate 8; last_applied=8
  Note over C: alt live event lost for seq 7 and later seq 9 arrives<br/>gap detected on 9 -> same GetHistory path
  Note over C: StreamReady/reconnect/foreground triggers catch-up GetHistory(after_seq=last_applied) always
```

Recovery triggers: StreamReady (open/resubscribe) · stream reconnect · foreground/visibility · gap detected · periodic 60s visible room · after own send ack mismatch.

## 7. Storage / persistence data flow

```mermaid
flowchart TD
  A[Shard writer<br/>room state, seq counters] -->|frame: len + crc32c + LogRecord proto| B[Current segment buffer]
  B -->|write2 at batch flush| C[Segment file shard-n/first_seq.seg<br/>rotate at 64 MiB]
  C -->|fdatasync group commit| D[Committed WAL]
  C -->|every 100k records / 128 MiB / shutdown| E[Snapshot: shard_seq + room states + last N msgs<br/>tmp -> fsync -> rename]
  D -->|replay records > snapshot shard_seq| F[Recovery: rebuild RoomState, room_seq, hot cache]
  E --> F
  C -->|cold_after_days policy| G[RustFS/S3 cold segments]
  G -->|history reads| H[MessageService.GetHistory]
  A -->|hot cache| I[Ring buffer last 200 msgs/room<br/>client_message_id dedupe map]
  A -->|warm cache (optional)| KV[(Kvrocks chat:room:hot:*)]
  I --> H
  D --> F
  F --> A
  D -->|WAL tail| IDX[Search indexer] -->|upsert/tombstone| SM[(Postgres search_messages<br/>pg_search BM25 index)]
```

```
request ─▶ shard queue ─▶ LogRecord ─▶ segment frame [u32 len][u32 crc][proto]
                                         │ write batched
                                         ▼
                               segment file ──fsync──▶ committed
                                         │
                     ┌───────────────────┼────────────────────┬─────────────────────┐
                     ▼                   ▼                    ▼                     ▼
               hot room ring      snapshot (periodic)   cold offload (S3)   search indexer (async)
                     │                   │                    │                     │
                     └──────── GetHistory ───────────────────┘              Postgres pg_search
recovery: latest snapshot ─▶ replay WAL tail ─▶ verify contiguous shard_seq ─▶ ready
```

## 8. Core internal memory / shard model

```
Core process
├─ RPC handler pool (Connect/gRPC) ── auth interceptors ── session LRU ──▶ Kvrocks (read-through Postgres)
├─ Auth services (password/Argon2, go-webauthn ceremonies, TOTP, OIDC HTTP) ──▶ Kvrocks ceremonies + Postgres
├─ Realtime hub ── stream registry (session → streams, room → streams, user → streams) + per-stream queues (256)
│                  └─ presence updates ──▶ Kvrocks chat:presence:*
├─ Room shards [0..N)
│   ├─ shard 0: single writer ── RoomState map ── WAL writer ── segment index
│   ├─ shard 1: ...
│   └─ shard N-1
├─ Committed event fan-in ──▶ hub (in-process) + search indexer queue
├─ Metadata store adapter (Postgres + ParadeDB) / membership cache (LRU)
├─ State cache adapter (Kvrocks: session, rate limit, ceremony, presence, hot room)
├─ Blob store adapter (RustFS/S3 presign) and Mailer adapter (SMTP)
room_id -> shard = hash(room_id) % N ; all room events serialized per shard writer
```

## 9. Client sync state machine

```mermaid
stateDiagram-v2
  [*] --> Boot
  Boot --> LoggedOut: no token
  Boot --> Connecting: token present
  LoggedOut --> Connecting: auth flow ok (SessionGrant)
  LoggedOut --> MfaPending: AuthResult.mfa
  MfaPending --> Connecting: CompleteMfa ok
  Connecting --> Online: RPC ok + Subscribe StreamReady + catch-up done
  Connecting --> Offline: network fail
  Online --> Reconnecting: stream drop / network change
  Online --> Offline: network lost
  Online --> Background: app hidden/backgrounded
  Background --> Reconnecting: foreground
  Reconnecting --> Online: Subscribe ok + catch-up GetHistory done
  Reconnecting --> Offline: give up -> backoff retry
  Offline --> Reconnecting: connectivity restored
  Online --> LoggedOut: logout / session revoked
  Offline --> LoggedOut: logout / session revoked
```

Per-room event application:

```
event.room_seq == last_seq+1   -> apply, persist, last_seq++
event.room_seq  > last_seq+1   -> buffer; GetHistory(after_seq=last_seq) until contiguous; apply
event.room_seq <= last_seq     -> duplicate/stale ignore (reconcile cmid only)
own ack(client_message_id)     -> replace pending with Message (dedupe vs stream event)
typing/presence/user events    -> handle by type (no seq, never persisted as room history)
```

## 10. Deployment (v1 single node — Podman Compose)

```mermaid
flowchart LR
  U[Users] -->|HTTPS + HTTP/2| RP[proxy :8080/:8443 dev, :80/:443 prod]
  subgraph host[Single host / Podman network]
    RP -->|HTTP/2 h2c core:9000| CORE[core :9000 API, :9100 admin]
    CORE --> PG[(paradedb :5432<br/>Postgres + pg_search + pgvector)]
    CORE --> KV[(kvrocks :6666)]
    CORE -->|S3 API| MIN[(rustfs :9000 internal / 9002 dev host)]
    CORE -->|SMTP 1025| MP[(mailpit dev only :8025 UI)]
    CORE -->|WAL disk NVMe| DISK[(/var/lib/chat/wal + snapshots)]
    RP -->|static| STATIC[Qwik build assets]
  end
  U -->|presigned PUT/GET HTTP :9002 dev| MIN
```

```
Host ports (dev, loopback-bound except proxy):
  8080/8443 proxy (Caddy) → core:9000 (HTTP/2) + static web
  127.0.0.1:9000 core ConnectRPC API + OIDC auth endpoints
  127.0.0.1:9100 core admin: /healthz /readyz /metrics (Prometheus, not proxied)
  127.0.0.1:5432 Postgres+ParadeDB (data: pgdata)
  127.0.0.1:6666 Kvrocks (password; data: kvrocksdata; maxmemory 512mb, volatile-lru, AOF everysec+RDB)
  127.0.0.1:9002 RustFS S3 API (console 9003; data: rustfsdata; bucket chat-blobs)
  127.0.0.1:1025 Mailpit SMTP (web UI 8025; dev only)
```

## 11. Data model (ER)

```mermaid
erDiagram
  USERS ||--o| PASSWORD_CREDENTIALS : has
  USERS ||--o{ PASSKEYS : registers
  USERS ||--o{ IDENTITIES : links
  USERS ||--o| TOTP_CREDENTIALS : enables
  USERS ||--o{ RECOVERY_CODES : owns
  USERS ||--o{ EMAIL_TOKENS : requests
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ AUTH_AUDIT : generates
  USERS ||--o{ ROOM_MEMBERS : joins
  USERS ||--o{ READ_STATES : has
  USERS ||--o{ ATTACHMENTS : uploads
  USERS ||--o{ PUSH_TOKENS : registers
  ROOMS ||--o{ ROOM_MEMBERS : contains
  ROOMS ||--o{ READ_STATES : has
  ROOMS ||--o{ ATTACHMENTS : binds
  ROOMS ||--o| DOCUMENTS : holds
  ROOMS ||--o{ FORUM_POSTS : contains
  FORUM_POSTS ||--o{ FORUM_COMMENTS : contains
  USERS ||--o{ FORUM_POSTS : authors
  USERS ||--o{ FORUM_COMMENTS : authors

  USERS { text id PK text handle text display_name text email timestamptz email_verified_at }
  PASSWORD_CREDENTIALS { text user_id PK text password_hash }
  PASSKEYS { text id PK text user_id FK bytea credential_id bytea public_key bigint sign_count }
  IDENTITIES { text provider PK text subject PK text user_id FK text email boolean email_verified }
  TOTP_CREDENTIALS { text user_id PK bytea secret_ciphertext bigint last_used_step }
  RECOVERY_CODES { text user_id PK bytea code_hash timestamptz used_at }
  EMAIL_TOKENS { bytea token_hash PK smallint purpose timestamptz expires_at timestamptz used_at }
  SESSIONS { text id PK text user_id FK bytea token_hash smallint auth_method boolean mfa_verified timestamptz step_up_at timestamptz expires_at timestamptz revoked_at }
  AUTH_AUDIT { text id PK text user_id FK text event timestamptz created_at }
  ROOMS { text id PK smallint kind text name text owner_id FK text direct_key bigint last_seq }
  ROOM_MEMBERS { text room_id PK text user_id PK smallint role timestamptz joined_at }
  READ_STATES { text room_id PK text user_id PK bigint last_read_seq timestamptz updated_at }
  DOCUMENTS { text room_id PK text title text body_markdown bigint revision }
  ATTACHMENTS { text id PK text uploader_id FK text room_id text object_key bigint size smallint status }
  FORUM_POSTS { text id PK text room_id FK bigint room_seq text author_id FK bigint score }
  FORUM_COMMENTS { text id PK text post_id FK bigint room_seq text author_id FK smallint depth }
  PUSH_TOKENS { text token PK text user_id FK text device_id smallint platform }

  USERS ||--o{ MESSAGE_LOG : "sender (log, derived)"
  ROOMS ||--o{ MESSAGE_LOG : "room_id + room_seq (WAL, derived)"
  USERS ||--o{ SEARCH_MESSAGES : "sender (derived projection)"
```

Message log (WAL/snapshot) is the source of truth for messages; the ER shows metadata DB only.
`search_messages` (ParadeDB BM25) is a derived async projection from the WAL, not shown as truth.

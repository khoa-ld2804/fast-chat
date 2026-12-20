# 06 — Diagrams (ASCII + Mermaid)

Renders as Mermaid in GitHub/VS Code/Obsidian; ASCII versions are in each section for plain terminals.
Auth flows/details: docs/12. Realtime contract: docs/02 §7–§9.

## 1. System architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    WEB[Qwik web]
    RUNE[Rune native<br/>desktop + mobile]
  end

  EDGE[Reverse proxy / TLS<br/>HTTP/2 h2c + WS/HTTP-stream]

  subgraph core[Core Go stable / Zig extreme]
    API[ConnectRPC handler<br/>gRPC + Connect + gRPC-Web<br/>unary RPCs]
    AUTH[AuthService + OIDC HTTP<br/>password / passkey / TOTP]
    PUB[Centrifugo publisher<br/>gRPC server API<br/>async after commit]
    AUTHZ[Centrifugo authz<br/>connection/channel checks]
    SESS[(Kvrocks session cache<br/>+ in-process LRU)]
    SHARD[Room shards x N<br/>single writer each]
    WAL[(WAL segments<br/>group commit fsync)]
    SNAP[(Snapshots)]
    HOT[(Hot room cache)]
    IDX[Search indexer<br/>async projection]
  end

  CF[Centrifugo<br/>connections, channels,<br/>presence, short history]

  KV[(Kvrocks<br/>sessions, limits,<br/>ceremonies, hot room state)]
  PG[(Postgres + ParadeDB<br/>metadata truth + pg_search)]
  S3[(RustFS / S3<br/>blobs)]
  CDN[CDN]
  MAIL[Mailpit dev / SMTP prod]

  WEB & RUNE -->|RPC over HTTP/2| EDGE
  WEB & RUNE -->|Centrifugo binary Protobuf| EDGE
  EDGE -->|HTTP/2| API
  EDGE -->|WS/HTTP-stream| CF
  EDGE -->|HTTPS| AUTH
  API --> SESS
  API --> SHARD
  AUTH --> KV
  AUTH --> PG
  AUTH --> MAIL
  SESS --> KV
  SESS --> PG
  SHARD --> HOT
  SHARD --> WAL
  SHARD -->|committed events| PUB
  PUB -->|gRPC publish raw proto bytes| CF
  CF -->|authz proxy/credential check| AUTHZ
  AUTHZ -->|allow or deny| CF
  AUTHZ --> SESS
  CF -->|event payloads| WEB
  WAL --> SNAP
  WAL --> IDX
  IDX -->|upsert BM25 index| PG
  API --> PG
  API --> S3
  WEB & RUNE -->|presigned PUT/GET| S3
  S3 --> CDN
```

```
Clients ──RPC over HTTP/2──▶ proxy ──▶ Core ConnectRPC handler
  │                                        ├─ auth interceptors ─▶ Kvrocks session cache ─▶ Postgres
  │                                        ├─ AuthService/OIDC endpoints ─▶ Postgres, Kvrocks, SMTP
  │                                        ├─ Room shards ─▶ WAL + snapshots ─▶ hot cache
  │                                        ├─ committed events ─▶ Centrifugo publisher (gRPC server API, raw proto bytes)
  │                                        └─ WAL tail ─▶ search indexer ─▶ Postgres/ParadeDB pg_search
  ├──Centrifugo binary Protobuf via proxy──▶ Centrifugo ◀──publish── Core; Centrifugo ◀─authz─▶ Core
  └──presigned HTTPS──▶ RustFS/S3 ──▶ CDN
Core ──SQL──▶ Postgres+ParadeDB (auth, rooms, memberships, reads, documents, forum projections, search_messages)
Core ──RESP──▶ Kvrocks (sessions, rate limits, ceremonies, hot room cache) [derived, TTL-bound]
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

## 3. Open realtime stream (Centrifugo via proxy)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client sync engine
  participant Core as Core ConnectRPC + authz
  participant CF as Centrifugo
  participant KV as Kvrocks
  participant DB as Postgres

  C->>Core: authenticate with opaque session ct1_... (ConnectRPC auth flow)
  Core->>KV: session lookup (read-through Postgres on miss)
  alt invalid/revoked
    Core-->>C: unauthenticated
  else valid
    C->>Core: request realtime connection/channel authorization (proxy or credential mint)
    Core->>DB: validate membership for requested rooms (cache -> DB)
    Core-->>C: authorized connection/subscription (core-bound session, rooms)
    C->>CF: connect via proxy (binary Protobuf) + subscribe room:<room_id> channels
    CF->>Core: verify connection/channel authorization (proxy or credential)
    Core-->>CF: allow subscription (membership re-checked on version change)
    CF-->>C: subscribed (Centrifugo ack/heartbeat; logical StreamReady equivalent)
    C->>Core: GetHistory(after_seq=last_seq) / ListForumPosts / GetDocument (catch-up)
    Core-->>C: committed state
    loop live fan-out
      Core->>CF: gRPC server API publish raw RoomEvent/TypingEvent proto bytes
      CF-->>C: publication on room:<room_id> (binary Protobuf payload bytes)
      Core->>CF: publish UserEvent bytes on user:<user_id>
      CF-->>C: UserEvent publication
    end
  end
  Note over C,CF: on reconnect/error -> backoff reconnect + resubscribe + core catch-up
  Note over Core,CF: session revoke -> publish SESSION_REVOKED + server API disconnect
```

```
client                         proxy            Centrifugo                  core
  │ unary RPCs (HTTP/2) ──────────────────────────────────────────────▶ Connect handler ─▶ shard writer ─▶ WAL
  │ auth request (RPC) ───────────────────────────────────────────────▶ session + membership check
  │ ◀─ Centrifugo credential / proxy-authorized channels ──────────────
  │ connect + subscribe room:<id> (binary Protobuf) ─────▶ CF ──authz proxy/check──▶ core
  │ ◀─ subscribed + catch-up via reads (GetHistory/ListForum*/GetDocument) ──
  │ ◀─ RoomEvent/UserEvent/Typing/Presence bytes ─────── CF ◀─ gRPC publish raw proto bytes ── core (after commit)
  │ session revoked: CF disconnects via server API (+ SESSION_REVOKED best-effort)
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
  participant PUB as Async publisher (Centrifugo)
  participant CF as Centrifugo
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
  SH->>PUB: enqueue proto-encoded RoomEvent(room_seq) (async, off ack path)
  PUB->>CF: gRPC server API publish room:<room_id> raw proto bytes
  CF-->>R: RoomEvent message.created publication (binary Protobuf protocol)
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
  │◀─ ack Message ─────────┤   └ enqueue async publisher (raw proto bytes)
  │   reconcile by cmid    │                        └─ gRPC publish ─▶ Centrifugo ─▶ apply by room_seq
  │                        │                                                              gap → GetHistory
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
  W-->>Q: commit r1..r20 -> hot cache -> ack all waiters -> async Centrifugo publish
```

Effect: one fsync amortized across a batch; ack latency = batching delay (≤2ms) + write + fsync.

## 6. Realtime event / gap recovery

```mermaid
sequenceDiagram
  autonumber
  participant CF as Centrifugo (client connection)
  participant C as Client sync engine
  participant Core as Core MessageService

  CF-->>C: RoomEvent room_seq=8 (last_applied=5)
  C->>C: buffer seq 8; detect gap (need 6,7)
  C->>Core: GetHistory(room_id, after_seq=5, limit=50)
  Core-->>C: messages 6,7,8 (ascending)
  C->>C: apply 6,7; apply buffered 8; drop duplicate 8; last_applied=8
  Note over C: alt live event lost for seq 7 and later seq 9 arrives<br/>gap detected on 9 -> same GetHistory path
  Note over C: channel subscribed/reconnect/foreground triggers catch-up GetHistory(after_seq=last_applied) always
```

Recovery triggers: channel subscribed/ready (open/resubscribe) · realtime reconnect · foreground/visibility · gap detected · periodic 60s visible room · after own send ack mismatch.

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
├─ Realtime publisher ── Centrifugo gRPC server API client + async publish queue (raw proto bytes)
│                        └─ connection/channel authz hooks (proxy/credential) reuse session + membership cache
├─ (No subscriber registry/stream queues in core: Centrifugo owns connections, channels, presence, short history)
├─ Room shards [0..N)
│   ├─ shard 0: single writer ── RoomState map ── WAL writer ── segment index
│   ├─ shard 1: ...
│   └─ shard N-1
├─ Committed event fan-in ──▶ Centrifugo publisher + search indexer queue
├─ Metadata store adapter (Postgres + ParadeDB) / membership cache (LRU)
├─ State cache adapter (Kvrocks: session, rate limit, ceremony, hot room)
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
  Connecting --> Online: RPC ok + Centrifugo subscribed + catch-up done
  Connecting --> Offline: network fail
  Online --> Reconnecting: Centrifugo connection drop / network change
  Online --> Offline: network lost
  Online --> Background: app hidden/backgrounded
  Background --> Reconnecting: foreground
  Reconnecting --> Online: Centrifugo resubscribed + catch-up GetHistory done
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
    RP -->|WS/HTTP-stream| CF[centrifugo<br/>memory engine]
    CORE -->|gRPC server API publish| CF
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
  8080/8443 proxy (Caddy) → core:9000 (HTTP/2) + centrifugo (WS/HTTP-stream) + static web
  127.0.0.1:9000 core ConnectRPC API + OIDC auth endpoints
  127.0.0.1:9100 core admin: /healthz /readyz /metrics (Prometheus, not proxied)
  centrifugo: internal realtime endpoint (via proxy) + gRPC server API port for core (pin config/ports at release)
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
`search_messages` (ParadeDB BM25 with Lindera Japanese tokenization) is a derived projection, not shown as truth: single-node v1 syncs it via migration 0006 trigger on `messages`; the async WAL-tail indexer is the scale-out path.

## 12. Project management (Projects) — entities, task lifecycle & board realtime (implemented v1)

Design: `design/project-management.md`; **normative behavior/schema/RPCs: `docs/13-project-management.md`** (§3 domain, §5 schema, §6 API, §7 realtime/notifications); storage rationale: docs/07 §Project management; frontend modules: docs/11 §8. **Implemented v1 (PM0–PM1 scope as built; 2026-12-19) — migration `0008_project_management.sql`, `internal/projects/**` (42 `ProjectService` RPCs) + `SearchService.SearchTasks`, `internal/realtime` `project:<id>` channels (≤50); diagram reflects shipped schema**; the diagram below is a simplified overview of docs/13 §5.2 (`0008_project_management.sql`: `projects`, `project_members`, `project_sections`, `labels`, `project_tasks`, `task_labels`, `task_checklist_items`, `task_comments`, `task_links`, `task_attachments`, `project_activity`, `pm_notifications`, `pm_idempotency`, `message_task_refs`, `search_tasks` projection). Messages stay in the WAL/snapshot log; task links store only `kind` + `ref_id` (or https URL) and are resolved live against the caller's permissions — no snippets copied. `search_tasks` is a derived ParadeDB BM25 + Lindera projection refreshed by trigger in the task write transaction, never truth.

```mermaid
erDiagram
  WORKSPACES ||--o{ PROJECTS : contains
  USERS ||--o{ PROJECTS : "lead / creates"
  PROJECTS ||--o{ PROJECT_MEMBERS : "explicit members (LEAD/EDITOR/VIEWER)"
  USERS ||--o{ PROJECT_MEMBERS : "member"
  PROJECTS ||--o{ PROJECT_SECTIONS : "ordered board columns"
  PROJECTS ||--o{ LABELS : defines
  PROJECTS ||--o{ PROJECT_TASKS : contains
  PROJECT_SECTIONS ||--o{ PROJECT_TASKS : "section_id + rank"
  USERS ||--o{ PROJECT_TASKS : "assignee / creator"
  PROJECT_TASKS ||--o{ TASK_LABELS : tagged
  LABELS ||--o{ TASK_LABELS : "applied as"
  PROJECT_TASKS ||--o{ TASK_CHECKLIST_ITEMS : "checklist <=50"
  PROJECT_TASKS ||--o{ TASK_COMMENTS : "flat comments"
  USERS ||--o{ TASK_COMMENTS : writes
  PROJECT_TASKS ||--o{ TASK_LINKS : "MESSAGE / DOCUMENT_ROOM / FORUM_POST / EXTERNAL_URL"
  PROJECT_TASKS ||--o{ TASK_ATTACHMENTS : "bound attachments"
  ATTACHMENTS ||--o{ TASK_ATTACHMENTS : "existing attachment rows"
  PROJECT_TASKS ||--o{ TASK_WATCHERS : watches
  USERS ||--o{ TASK_WATCHERS : watches
  PROJECTS ||--o{ PROJECT_ACTIVITY : "ordered by seq"
  PROJECT_TASKS ||--o{ PROJECT_ACTIVITY : "emits"
  USERS ||--o{ PM_NOTIFICATIONS : receives
  PROJECT_TASKS ||--o{ PM_NOTIFICATIONS : "about"
  MESSAGES ||--o{ MESSAGE_TASK_REFS : "task_refs <=5"

  PROJECTS {
    text id PK
    text workspace_id FK
    text key "2-6 chars [A-Z][A-Z0-9]*, unique per workspace, immutable"
    text name
    text description_markdown
    text visibility "WORKSPACE | PRIVATE"
    text lead_id FK
    text status "ACTIVE | ARCHIVED (soft-deleted_at + purge_at 30d)"
    bigint activity_seq
    bigint version
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
    timestamptz purge_at
  }
  PROJECT_MEMBERS {
    text project_id PK
    text user_id PK
    text role "LEAD | EDITOR | VIEWER"
    timestamptz joined_at
  }
  PROJECT_SECTIONS {
    text id PK
    text project_id FK
    text name "1-48, unique per project"
    text kind "TODO | IN_PROGRESS | DONE"
    text rank "lexicographic fractional rank"
    bigint version
    timestamptz deleted_at
  }
  PROJECT_TASKS {
    text id PK
    text project_id FK
    text section_id FK
    bigint number "display key KEY-<number>, assigned from projects.task_seq"
    text title "1-200 code points"
    text description_markdown "<=16384 bytes"
    text assignee_id FK "nullable, single assignee"
    text priority "NONE | LOW | MEDIUM | HIGH | URGENT"
    date due_date "nullable, date-only YYYY-MM-DD"
    text rank "lexicographic rank within section"
    boolean completed "derived from section.kind = DONE, never client-writable"
    text created_by FK
    bigint version
    timestamptz completed_at
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  LABELS {
    text id PK
    text project_id FK
    text name "1-24, unique per project, <=50 labels"
    text tone "neutral | accent | success | warning | danger"
    bigint version
  }
  TASK_LABELS {
    text task_id PK
    text label_id PK "<=5 labels per task"
  }
  TASK_CHECKLIST_ITEMS {
    text id PK
    text task_id FK
    text text "1-200 code points"
    boolean done
    text rank
    bigint version
  }
  TASK_COMMENTS {
    text id PK
    text task_id FK
    text author_id FK
    text body_markdown "1-4000 bytes, flat"
    text client_comment_id "idempotency"
    bigint version
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  TASK_LINKS {
    text id PK
    text task_id FK
    text kind "MESSAGE | DOCUMENT_ROOM | FORUM_POST | EXTERNAL_URL"
    text ref_id "nullable for EXTERNAL_URL"
    text url "only EXTERNAL_URL, https, <=2048 bytes"
    text created_by FK
    timestamptz created_at
  }
  TASK_ATTACHMENTS {
    text task_id PK
    text attachment_id PK "existing ATTACHMENTS rows, <=20/task, 25 MiB each"
    text added_by FK
    timestamptz created_at
  }
  TASK_WATCHERS {
    text task_id PK
    text user_id PK
  }
  PROJECT_ACTIVITY {
    bigint project_id_seq PK "project-scoped seq, total order per project"
    text project_id FK
    text task_id FK "nullable"
    text actor_id FK
    text type "PROJECT_UPDATED / SECTION_* / LABEL_* / TASK_CREATED|UPDATED|MOVED|DELETED / COMMENT_*"
    jsonb payload "compact diff + entity refs"
    timestamptz created_at
  }
  PM_NOTIFICATIONS {
    text id PK
    text user_id FK
    text workspace_id
    text kind "ASSIGNED | MENTIONED | COMMENTED | COMPLETED | PROJECT_ACCESS"
    text project_id FK
    text task_id FK
    text comment_id FK "nullable"
    text actor_id FK
    timestamptz created_at
    timestamptz read_at
    bigint version
  }
  MESSAGE_TASK_REFS {
    text message_id PK
    text task_id PK "<=5 task refs per message"
  }
```

Notes: exact DDL/columns/constraints are normative in docs/13 §5.2 (this ER is a readable overview, not a second schema). `PROJECTS.task_seq` allocates `<KEY>-<number>` inside the create transaction; `search_tasks` (task_id, project_id, workspace_id, visibility, title, description_markdown, label_names[], updated_at; title weighted above description) is a derived projection, not shown. No milestones table in v1 (PM v2). `task_links` unique `(task_id, kind, ref_id)` for non-URL kinds; titles/snippets never stored; reads resolve live and return `{kind, accessible:false}` with no existence leak. Permissions: effective permission = workspace role + project role (`LEAD`/`EDITOR`/`VIEWER`); `PRIVATE` projects visible to explicit members + workspace owners/admins; `WORKSPACE` visible to all workspace members (join as EDITOR).

### 12.1 Task lifecycle & move (optimistic + `base_version` reconcile)

```mermaid
sequenceDiagram
  autonumber
  actor U as User (card drag / keyboard move / Move to…)
  participant C as Qwik client (core/projects store + outbox)
  participant API as Go core ProjectService (ConnectRPC)
  participant PG as Postgres (project_tasks + project_activity + pm_idempotency)
  participant CF as Centrifugo project:<project_id>
  participant O as Other clients
  U->>C: drop in section S / Enter in move mode / menu
  C->>C: optimistic move (temp rank, pending mutation one per entity)
  C->>API: MoveTask(task_id, target_section_id, after_task_id, base_version, client_request_id)
  API->>PG: BEGIN; idempotency check(client_request_id); SELECT tasks/section FOR UPDATE; RBAC EDITOR+
  alt base_version matches
    PG->>PG: fractional rank between neighbors (rebalance per docs/13 §5.1); version++; completed derived from section.kind; append PROJECT_ACTIVITY(seq)
    PG-->>API: commit(Task snapshot, activity seq)
    API-->>C: Task(version+1, rank, section_id)
    API--)CF: publish ProjectEvent(TASK_MOVED, seq, full Task snapshot) after commit (async)
    CF--)O: apply strictly by seq (higher version wins; own client_request_id deduped)
    C->>C: reconcile ack/event; clear pending
  else version_conflict (task changed since loaded)
    PG-->>API: current Task
    API-->>C: failed_precondition/version_conflict + current Task
    C->>C: roll back optimistic move; refetch task/sections (GetTask/ListTasks); show notice "changed since you opened it" + Show latest; keep drafts where safe; no auto-retry
  else transport failure / offline
    C->>C: keep optimistic card + queued glyph; persist outbox entry (one pending mutation per entity; later edit coalesces or aborts visibly)
    C->>API: replay on reconnect with same client_request_id (idempotent; backoff+jitter)
    Note over C,API: conflict on replay follows the same rollback + notice path
  end
```

```text
ASCII summary:
  UI action ──► optimistic move (temp rank) ──► MoveTask(base_version, client_request_id)
       ▲                                               │
       │                                    ┌──────────┴──────────┐
       │                                    ▼                     ▼
       │                             ack/event(version+)   version_conflict
       │                                    │                     │
       └──── reconcile by version ──────────┘                     ▼
                                                   rollback + refetch + notice (Show latest, drafts kept)
  Postgres commit ──► async Centrifugo ProjectEvent(seq, full snapshot) ──► others (order by seq; gap → SyncProject)
```

ASCII lifecycle: `TODO section → IN_PROGRESS section → DONE section` (any section to any section allowed; `completed=true`/`completed_at` derived only when target section kind is DONE, cleared on leaving). Sections can be created/renamed/reordered/deleted by LEAD/EDITOR (≤20, ≥1 per kind; delete asks target section for contained tasks). Checklist item changes fold into `TASK_UPDATED` (no separate activity/notification). Deleting a task is soft delete (`TaskDeleted`); comments/tombstones/activity remain for audit; deleted project is `deleted_at` + 30-day `purge_at` (restorable by support path if configured, else purged by sweeper).

### 12.2 Board realtime (`SyncProject`) + message → task / task refs

```mermaid
sequenceDiagram
  autonumber
  actor U as User in #design chat
  participant W as Qwik client (chat + projects)
  participant API as Go core (ProjectService / MessageService / SearchService)
  participant PG as Postgres (+ search_tasks trigger)
  participant CF as Centrifugo (room:<id>, project:<id>, user:<id>)
  participant B as Other clients viewing board
  U->>W: message hover → Create task → QuickCreateDialog → submit
  W->>API: CreateTaskFromMessage(message_id, project_id, section_id?, client_request_id, client_task_id?)
  API->>PG: BEGIN; verify room read + project EDITOR; allocate task_seq; insert project_tasks + TASK_LINKS(MESSAGE) + watcher(creator) + PROJECT_ACTIVITY(seq) + notification?; search_tasks trigger
  PG-->>API: commit(Task snapshot, seq)
  API-->>W: Task (temp client_task_id replaced)
  API--)CF: publish ProjectEvent(TASK_CREATED, seq, Task) on project:<id>
  CF--)B: insert/move card in section (apply by seq; own request deduped)
  Note over U,B: Sharing a task to a room: SendMessage(task_refs ≤5) → message carries refs; readers resolve via ResolveTaskRefs (≤20) → accessible summary or {accessible:false} "Task unavailable"
  B->>API: subscribe/reconnect/foreground → GetProject(activity_seq) → SyncProject(after_seq=last_seq)
  API-->>B: ordered ProjectEvents (or full_snapshot=true → replace project/sections/labels + ListTasks)
  Note over B,CF: Client applies events strictly by seq; gap → SyncProject; user:<id> carries NotificationSummary unread_count; project channel auth revalidated on membership/visibility change.
```

ASCII sync: `subscribe project:<id> → GetProject (activity_seq) → SyncProject(after_seq=last_seq) → apply events by seq; gap/snapshot → replace project+sections+labels, refetch ListTasks`. Notifications: created in the triggering transaction (`ASSIGNED`, `MENTIONED`, `COMMENTED`, `COMPLETED`, `PROJECT_ACCESS`; no self-notify; consecutive identical deduped); `NotificationSummary` coalesced snapshot on `user:<id>`; inbox `ListNotifications` day-grouped; click marks read via `MarkNotificationsRead` then `GetTask` navigation (stale → "Task unavailable" + read). Offline: task field edits, moves, checklist, comments queue with one pending mutation per entity; project/section/label creation, attachments, links/invites require connection (docs/13 §7.2).

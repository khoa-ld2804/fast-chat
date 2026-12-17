# 06 — Diagrams (ASCII + Mermaid)

Renders as Mermaid in GitHub/VS Code/Obsidian; ASCII versions are in each section for plain terminals.

## 1. System architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    WEB[Qwik web]
    DESK[Rune desktop]
    MOB[Swift mobile]
  end

  EDGE[Reverse proxy / TLS<br/>h2 + WS upgrade]

  subgraph core[Core Go stable / Zig extreme]
    API[ConnectRPC handler<br/>gRPC + Connect + gRPC-Web]
    AUTH[Auth HTTPS<br/>OAuth exchange]
    PROXY[Centrifugo proxy<br/>Connect / Refresh]
    SESS[(Session cache<br/>sharded map)]
    SHARD[Room shards x N<br/>single writer each]
    WAL[(WAL segments<br/>group commit fsync)]
    SNAP[(Snapshots)]
    HOT[(Hot room cache)]
    PUB[Publisher queue]
  end

  CF[CENTRIFUGO v6<br/>WS fan-out, presence, history]
  PG[(Postgres<br/>metadata)]
  S3[(S3 / MinIO<br/>blobs)]
  CDN[CDN]

  WEB -->|HTTPS static| EDGE
  DESK -->|HTTPS static| EDGE
  MOB -->|HTTPS static| EDGE
  EDGE -->|HTTP/2| API
  EDGE -->|HTTPS| AUTH
  EDGE -->|WSS| CF

  WEB & DESK & MOB -->|gRPC/Connect writes| EDGE
  WEB & DESK & MOB -->|WSS protobuf| CF

  API --> SESS
  API --> SHARD
  AUTH --> SESS
  AUTH --> PG
  SESS --> PG
  PROXY --> SESS
  CF -->|gRPC Connect / Refresh| PROXY
  SHARD --> HOT
  SHARD --> WAL
  WAL --> SNAP
  SHARD --> PUB
  PUB -->|publish proto| CF
  API --> PG
  API --> S3
  WEB & DESK & MOB -->|presigned PUT/GET| S3
  S3 --> CDN
```

```
Clients ──gRPC/Connect (HTTP/2)──▶ Core API ──▶ Shards ──▶ WAL ──▶ Snapshot
  │                                             └─▶ Hot cache
  │                                             └─▶ Publisher ──▶ Centrifugo ──WSS──▶ Clients
  └──WSS──▶ Centrifugo ──gRPC Connect/Refresh──▶ Core proxy ──▶ Session cache
Clients ──presigned HTTPS──▶ S3/MinIO ──▶ CDN
Core ──SQL──▶ Postgres (users, sessions, rooms, memberships, reads, attachments)
```

## 2. Login handshake (HTTPS only)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant B as System browser
  participant IdP as OAuth IdP
  participant Core as Core HTTPS
  participant DB as Postgres

  C->>B: open authorize URL (PKCE code_challenge)
  B->>IdP: login + consent
  IdP-->>B: redirect with code
  B-->>C: code via loopback / deep link / same-origin
  C->>Core: POST /auth/oauth/exchange {provider, code, code_verifier, redirect_uri}
  Core->>IdP: token + profile exchange
  Core->>DB: upsert user + identity, insert session(token_hash)
  Core-->>C: {token: "ct1_...", expires_at, user}
  Note over C: store token in memory + platform storage
  C->>Core: gRPC GetMe (authorization: Bearer ct1_...)
  Core-->>C: User
```

## 3. Open realtime connection (opaque token, Centrifugo proxy)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (centrifuge SDK)
  participant CF as Centrifugo
  participant P as Core proxy (gRPC)
  participant S as Session cache

  C->>CF: WS connect, data={"token":"ct1_..."}
  CF->>P: CentrifugoProxy.Connect(client, transport, data)
  P->>S: SHA-256(token) lookup
  alt valid
    S-->>P: session(user_id, expires_at)
    P-->>CF: ConnectResponse(user, expire_at, server subscriptions room.x, room.x.typing, user.y)
    CF-->>C: connected + subscriptions
  else invalid / revoked
    P-->>CF: permission denied
    CF-->>C: disconnect 3500
  end
  Note over CF,P: on session expiry -> Refresh proxy -> new expire_at or reject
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
  participant PUB as Publisher queue
  participant CF as Centrifugo
  participant R as Other members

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
  SH-->>PUB: enqueue RoomEvent(room_seq)
  PUB->>CF: publish room.{id} protobuf (async, retry)
  CF-->>R: WS RoomEvent message.created
  R->>R: apply if contiguous else gap-fill GetHistory
```

ASCII pipeline:

```
client                   core                                              centrifugo     receivers
  │ optimistic UI          │
  ├─ SendMessage ─────────▶│ auth → authz → limits → shard queue
  │                        │   └ dedupe client_message_id
  │                        │   └ assign room_seq + shard_seq
  │                        │   └ WAL append ─ group commit ─ fdatasync
  │                        │   └ apply hot cache
  │◀─ ack Message ─────────┤   └ enqueue publish
  │   reconcile by cmid    │                              publish room.{id} ─▶ │ ─WS─▶ apply by room_seq
  │                        │                                                   │       gap → GetHistory
```

## 5. Group commit timeline

```mermaid
sequenceDiagram
  participant W as Shard writer
  participant Q as Waiter queue
  participant F as Segment fd

  W->>Q: r1 append (t=0.0ms)
  W->>Q: r2 append (t=0.2ms)
  W->>Q: r3 append (t=0.5ms)
  Note over W: oldest waiter age < 2ms -> keep batching
  W->>Q: r4..r20 append (up to 2ms or 256 records)
  W->>F: write(2) all buffered frames
  W->>F: fdatasync()
  F-->>W: done (~0.3-2ms)
  W-->>Q: commit r1..r20 -> hot cache -> ack all waiters -> publish events
```

Effect: one fsync amortized across a batch; ack latency = batching delay (≤2ms) + write + fsync.

## 6. Realtime event / gap recovery

```mermaid
sequenceDiagram
  autonumber
  participant CF as Centrifugo
  participant C as Client sync engine
  participant Core as Core MessageService

  CF-->>C: RoomEvent room_seq=8 (last_applied=5)
  C->>C: buffer seq 8; detect gap (need 6,7)
  C->>Core: GetHistory(room_id, after_seq=5, limit=50)
  Core-->>C: messages 6,7,8 (ascending)
  C->>C: apply 6,7; apply buffered 8; drop duplicate 8; last_applied=8
  Note over C: alt publish lost for seq 7 and later seq 9 arrives<br/>gap detected on 9 -> same GetHistory path
  Note over C: reconnect/foreground triggers catch-up GetHistory(after_seq=last_applied) always
```

Recovery triggers: subscribe ack · WS reconnect · foreground/visibility · gap detected · periodic 60s visible room · after own send ack mismatch.

## 7. Storage / persistence data flow

```mermaid
flowchart TD
  A[Shard writer<br/>room state, seq counters] -->|frame: len + crc32c + LogRecord proto| B[Current segment buffer]
  B -->|write2 at batch flush| C[Segment file shard-n/first_seq.seg<br/>rotate at 64 MiB]
  C -->|fdatasync group commit| D[Committed WAL]
  C -->|every 100k records / 128 MiB / shutdown| E[Snapshot: shard_seq + room states + last N msgs<br/>tmp -> fsync -> rename]
  D -->|replay records > snapshot shard_seq| F[Recovery: rebuild RoomState, room_seq, hot cache]
  E --> F
  C -->|cold_after_days policy| G[S3/MinIO cold segments]
  G -->|history reads| H[MessageService.GetHistory]
  A -->|hot cache| I[Ring buffer last 200 msgs/room<br/>client_message_id dedupe map]
  I --> H
  D --> F
  F --> A
```

```
request ─▶ shard queue ─▶ LogRecord ─▶ segment frame [u32 len][u32 crc][proto]
                                         │ write batched
                                         ▼
                               segment file ──fsync──▶ committed
                                         │
                     ┌───────────────────┼────────────────────┐
                     ▼                   ▼                    ▼
               hot room ring      snapshot (periodic)   cold offload (S3)
                     │                   │                    │
                     └──────── GetHistory ───────────────────┘
recovery: latest snapshot ─▶ replay WAL tail ─▶ verify contiguous shard_seq ─▶ ready
```

## 8. Core internal memory / shard model

```
Core process
├─ RPC handler pool (Connect/gRPC) ── auth interceptor ── session cache (sharded map: sha256 -> Session)
├─ Centrifugo proxy server (Connect/Refresh) ── reads same session cache
├─ Room shards [0..N)
│   ├─ shard 0: single writer ── RoomState map ── WAL writer ── segment index
│   ├─ shard 1: ...
│   └─ shard N-1
├─ Publisher queue (bounded, retry backoff) ──▶ Centrifugo server API
├─ Metadata store adapter (Postgres) / membership cache (LRU)
└─ Blob store adapter (presign S3)
room_id -> shard = hash(room_id) % N ; all room events serialized per shard writer
```

## 9. Client sync state machine

```mermaid
stateDiagram-v2
  [*] --> Boot
  Boot --> LoggedOut: no token
  Boot --> Connecting: token present
  LoggedOut --> Connecting: login exchange ok
  Connecting --> Online: RPC ok + WS connected + subscriptions ack
  Connecting --> Offline: network fail
  Online --> Reconnecting: WS drop / network change
  Online --> Offline: network lost
  Online --> Background: app hidden/backgrounded
  Background --> Reconnecting: foreground
  Reconnecting --> Online: WS connect ok + catch-up GetHistory done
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
own ack(client_message_id)     -> replace pending with Message (dedupe vs WS event)
```

## 10. Deployment (v1 single node)

```mermaid
flowchart LR
  U[Users] -->|HTTPS/WSS| RP[Reverse proxy :443]
  subgraph host[Single host]
    RP -->|HTTP/2 loopback :9000| CORE[core :9000<br/>Connect API + auth + proxy]
    RP -->|WS :8000| CF[centrifugo :8000]
    CORE -->|publish API loopback| CF
    CF -->|gRPC proxy :9000| CORE
    CORE --> PG[(postgres :5432)]
    CORE --> MIN[(minio :9000)]
    CORE -->|WAL disk NVMe| DISK[(/var/lib/chat/wal + snapshots)]
    RP -->|static| STATIC[Qwik build assets]
  end
  U -->|presigned PUT/GET| MIN
```

## 11. Data model (ER)

```mermaid
erDiagram
  USERS ||--o{ IDENTITIES : has
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ ROOM_MEMBERS : joins
  USERS ||--o{ READ_STATES : has
  USERS ||--o{ ATTACHMENTS : uploads
  USERS ||--o{ PUSH_TOKENS : registers
  ROOMS ||--o{ ROOM_MEMBERS : contains
  ROOMS ||--o{ READ_STATES : has
  ROOMS ||--o{ ATTACHMENTS : binds

  USERS { text id PK text handle text display_name text avatar_url timestamptz created_at }
  IDENTITIES { text provider PK text subject PK text user_id FK text email }
  SESSIONS { text id PK text user_id FK text device_id bytea token_hash timestamptz expires_at timestamptz revoked_at }
  ROOMS { text id PK smallint kind text name text owner_id FK text direct_key bigint last_seq timestamptz last_activity_at }
  ROOM_MEMBERS { text room_id PK text user_id PK smallint role timestamptz joined_at }
  READ_STATES { text room_id PK text user_id PK bigint last_read_seq timestamptz updated_at }
  ATTACHMENTS { text id PK text uploader_id FK text room_id text object_key text content_type bigint size smallint status }
  PUSH_TOKENS { text token PK text user_id FK text device_id smallint platform }

  USERS ||--o{ MESSAGE_LOG : "sender (log, derived)"
  ROOMS ||--o{ MESSAGE_LOG : "room_id + room_seq (WAL, derived)"
```

Message log (WAL/snapshot) is the source of truth for messages; the ER shows metadata DB only.

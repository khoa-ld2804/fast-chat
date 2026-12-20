# k6 mixed-load test

Targets the live core API (Connect JSON over HTTP) with a realistic workspace session mix:
search (Japanese + `load`), history, presence, read receipts, send message, and PM reads/search.

## Prerequisites

- core running (`BASE_URL`, default `http://127.0.0.1:58080`)
- loadtest dataset seeded (`ROOM_ID`, default `load-room-0004`)
- k6 v2.x

## Run

```sh
k6 run \
  -e BASE_URL=http://127.0.0.1:58080 \
  -e WORKSPACE_ID=chat \
  -e ROOM_ID=load-room-0004 \
  -e SESSIONS=8 \
  tests/k6/load.js
```

`SESSIONS` defaults to 8 (session cap is 10; exceeding it revokes the oldest sessions and
produces 401s). Optional overrides: `USER_EMAIL`, `USER_PASSWORD`, `PROJECT_ID`, `TASK_ID`.

Profile: ramp 0→30 VUs (20s), 30→100 VUs (20s), hold 100 VUs (45s), ramp down (10s), with
0.25–0.8s think time per iteration.

## Million-request run

`tests/k6/million.js` uses `shared-iterations` with no think time (read-heavy mix: history,
search, project/task reads, task search):

```sh
k6 run \
  -e BASE_URL=http://127.0.0.1:58080 \
  -e WORKSPACE_ID=chat \
  -e ROOM_ID=load-room-0004 \
  -e SESSIONS=8 \
  -e ITERATIONS=1000000 \
  -e VUS=200 \
  -e MAX_DURATION=45m \
  tests/k6/million.js
```

`MAX_DURATION` defaults to 20m; raise it for a single-run 1M request test.

## Constant-arrival-rate limit probe

`tests/k6/rate.js` drives a fixed request rate (`RATE`, default 1000/s) with open-loop arrival and
spawns VUs as needed (`PRE_VUS`, `MAX_VUS`, `DURATION`). Thresholds require no dropped iterations,
<1% failed requests, and >99% successful checks.

```sh
k6 run -e RATE=1000 -e DURATION=60s tests/k6/rate.js
```

Local single-node observations:

Before optimization (search hydrated 25 messages via 50 sequential SQL round-trips; 12-connection pool):

| Target | Started | Dropped | Failed RPCs | Result |
|---:|---:|---:|---:|---|
| 1000/s | 36,271 | 23,731 | 27.0% (search 503) | fails |
| 600/s | 22,590 | 4,410 | 21.7% (search 503) | fails |
| 500/s | 20,601 | 1,900 | 25.5% (search 503) | fails |
| 400/s | 17,869 | 134 | 0% | near saturation |

After batch search hydration + 50-connection pool:

| Target | Started | Dropped | Failed RPCs | Latency (p95) | Result |
|---:|---:|---:|---:|---:|---|
| **1000/s** | 60,001 | **0** | **0** | **340ms** | **passes** |
| 1200/s | 53,533 | 468 | 0 | 1.10s | near limit |
| 1500/s | 59,663 | 7,838 | 1 | 4.25s | fails drops |

Single-node open-loop limit is now ~1,170 RPS sustained clean; 1,000 RPS passes all thresholds.

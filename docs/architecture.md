# Krikbuzz Live — Architecture

## 1. System overview

Krikbuzz Live is a single-backend-instance, event-driven cricket match centre. The React client reads match snapshots and history over HTTP and subscribes to delivery updates over WebSocket. Express handles authentication and application endpoints. MongoDB is the persistent source of truth for users, matches, deliveries, predictions and chat messages.

```mermaid
flowchart LR
    Browser[React + Vite client]
    API[Express API]
    WS[WebSocket server]
    DB[(MongoDB)]
    Sim[Demo ball simulator]
    AI[Optional Gemini API]

    Browser -->|REST /api| API
    Browser <-->|/ws?matchId&since| WS
    API --> DB
    WS --> DB
    Sim --> DB
    Sim --> WS
    Sim -. asynchronous commentary .-> AI
    API -. moderation / grounded phrasing .-> AI
```

### Main responsibilities

| Component | Responsibility |
|---|---|
| React/Vite client | Dashboard, authentication UI, match views, predictions, chat, Ask the Match and reconnecting WebSocket client |
| Express API | HTTP routing, request validation, JWT authentication, role checks and application services |
| WebSocket server (`ws`) | Accept `/ws` upgrades, replay stored events after a client sequence, then forward live events |
| MongoDB/Mongoose | Durable records and unique indexes for users, deliveries and predictions |
| Demo simulator | Server-owned generation of illustrative deliveries for match ID `demo` |
| Gemini integration | Optional commentary enhancement, chat classification and constrained Q&A phrasing |

## 2. Request and event flows

### 2.1 Authentication

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Express API
    participant D as MongoDB
    C->>A: POST /api/auth/signup or /login
    A->>D: Find/create user
    A->>A: bcrypt password verification/hash
    A->>A: Sign JWT with server JWT_SECRET
    A-->>C: { token, user }
    C->>A: Protected request + Bearer token
    A->>A: Verify JWT and enforce role where required
    A-->>C: Protected response
```

Signup hashes the password with bcrypt before persistence. A user's role is assigned on the server: the email matching `ADMIN_EMAIL` receives the admin role at account creation; other new accounts receive the fan role. The manual simulation route uses authentication and admin-only middleware. The browser must not be trusted to assign its own role.

### 2.2 Ball creation and broadcast

```mermaid
sequenceDiagram
    participant S as Simulator / Admin route
    participant L as Live service
    participant D as MongoDB
    participant W as WebSocket clients
    S->>L: createDelivery(matchId)
    L->>D: Determine next sequence and legal-ball position
    L->>D: Insert delivery record
    D-->>L: Persisted delivery
    L-->>W: Broadcast { type: "ball", seq, ball }
    L-->>L: Start optional AI commentary asynchronously
    L->>D: Update commentary if model returns usable text
    L-->>W: Optional { type: "commentary", seq, commentary }
```

Delivery persistence and the initial ball broadcast do not wait for the optional commentary request. The simulator runs in the backend process and creates a delivery approximately every 2.5 seconds by default. `SIMULATOR_INTERVAL_MS` is clamped to the range 1,000–3,000 ms. `SIMULATOR_ENABLED=false` disables it.

The demo feed is random, synthetic data. It is not connected to an official cricket scoring provider.

### 2.3 WebSocket reconnect and replay

The client connects using:

```text
/ws?matchId=demo&since=<last-received-sequence>
```

The server's replay service follows this order:

1. Attach a temporary live subscriber before querying MongoDB.
2. Buffer live messages that arrive while historical replay is running.
3. Query stored deliveries for the match where `seq > since`, sorted ascending.
4. Send the historical deliveries in sequence order.
5. Drain buffered live messages, skipping any sequence already included in history.
6. Continue forwarding live messages directly.

This buffering closes the race window between reading history and subscribing to live updates. The client should retain its last successfully processed sequence and deduplicate by sequence. The current subscriber registry is process-local; it is not a multi-instance fanout system.

## 3. Persistence model

The Mongoose models are defined in `server/src/models/index.js`.

### 3.1 Collections and fields

| Model / collection | Main fields | Purpose and constraints |
|---|---|---|
| `User` / `users` | `name`, `email`, `passwordHash`, `role`, `createdAt` | Unique normalized email; role enum `fan` or `admin`; password stored as bcrypt hash |
| `Match` / `matches` | `matchId`, `teamA`, `teamB`, `status`, `venue`, `format`, `createdAt` | Unique match identifier; demo match is seeded with ID `demo` |
| `Ball` / `balls` | `matchId`, `seq`, `innings`, `over`, `ball`, `runs`, `extras`, `isWide`, `isNoBall`, `wicket`, `batsman`, `bowler`, `commentary`, `createdAt` | Delivery event; unique compound index `{ matchId: 1, seq: 1 }` |
| `Prediction` / `predictions` | `matchId`, `userId`, `innings`, `over`, `bucket`, `points`, `createdAt` | One prediction per user/match/innings/over; unique compound index on those identity fields |
| `Chat` / `chats` | `matchId`, `user`, `text`, `createdAt` | Persisted fan message; text maximum 240 characters |

### 3.2 Relationships

```mermaid
erDiagram
    USER ||--o{ PREDICTION : submits
    USER ||--o{ CHAT : writes
    MATCH ||--o{ BALL : contains
    MATCH ||--o{ PREDICTION : receives
    MATCH ||--o{ CHAT : contains
    USER {
      ObjectId _id PK
      string name
      string email UK
      string passwordHash
      string role
    }
    MATCH {
      string matchId PK
      string teamA
      string teamB
      string status
    }
    BALL {
      ObjectId _id PK
      string matchId FK
      number seq
      number innings
      number over
      number ball
      number runs
      number extras
      boolean isWide
      boolean isNoBall
      boolean wicket
    }
    PREDICTION {
      ObjectId _id PK
      string matchId FK
      ObjectId userId FK
      number innings
      number over
      string bucket
      number points
    }
    CHAT {
      ObjectId _id PK
      string matchId FK
      ObjectId user FK
      string text
    }
```

The `matchId` fields on balls, predictions and chat are application-level references to `Match.matchId`; they are not declared as Mongoose ObjectId references. `Prediction.userId` and `Chat.user` reference the `User` collection.

## 4. Scoring and prediction rules

### 4.1 Delivery events and legal balls

Each stored ball is a delivery event with its own sequence. Legal-ball count is derived by excluding wides and no-balls. Therefore, a wide or no-ball remains part of the event history but does not advance the legal-ball count or over position. The simulator currently generates wides but sets `isNoBall` to false; the schema and scoring logic include a no-ball field for the delivery model.

The conventional overs display is derived from legal balls:

```text
completed_overs = floor(legal_balls / 6)
balls_in_current_over = legal_balls % 6
overs_display = completed_overs + "." + balls_in_current_over
run_rate = total_runs / (legal_balls / 6)   // when legal_balls > 0
```

Total runs must include batter runs plus extras. Wickets are counted from delivery records where `wicket` is true. Any UI aggregation should use numeric defaults for absent values and must not calculate with `undefined` or `null`.

### 4.2 Prediction lifecycle

The accepted buckets are:

- `0-5`
- `6-10`
- `11+`

The API checks whether the selected over has started before accepting a prediction. A unique compound index prevents a second prediction by the same user for the same match, innings and over. When the simulator completes an over, it totals runs plus extras for that over and awards:

| Result | Points |
|---|---:|
| Exact bucket | 10 |
| Adjacent bucket | 3 |
| Non-adjacent bucket | 0 |

The current settlement service is implemented for the simulator's first innings. Before extending to multiple innings or an external match feed, make innings-aware legal-ball and settlement queries explicit and test them.

## 5. HTTP and WebSocket interface

### HTTP routes

| Method | Route | Access | Response intent |
|---|---|---|---|
| GET | `/api/health` | Public | Health status |
| POST | `/api/auth/signup` | Public | Create account and return JWT + user |
| POST | `/api/auth/login` | Public | Verify password and return JWT + user |
| GET | `/api/matches` | Public | List matches |
| GET | `/api/matches/:id/balls?since=N` | Public | Ordered stored delivery history after sequence N |
| GET | `/api/matches/:id/leaderboard` | Public | Prediction points leaderboard |
| POST | `/api/matches/:id/predictions` | Authenticated fan | Submit an over prediction |
| POST | `/api/matches/:id/chat` | Authenticated fan | Submit moderated chat message |
| POST | `/api/matches/:id/ask` | Public | Answer a supported question from stored match data |
| POST | `/api/matches/:id/simulate` | Admin only | Create a manual demo delivery |

### WebSocket

```text
/ws?matchId=<match-id>&since=<integer-sequence>
```

A delivery message has this shape:

```json
{
  "type": "ball",
  "seq": 123,
  "ball": {
    "matchId": "demo",
    "seq": 123,
    "over": 4,
    "ball": 2,
    "runs": 4,
    "extras": 0,
    "isWide": false,
    "isNoBall": false,
    "wicket": false
  }
}
```

The `seq` above is illustrative. Clients should treat the persisted sequence as the ordering key, not assume a fixed value or delivery rate.

## 6. AI boundaries and fallback behaviour

The optional Gemini integration is in `server/src/services/ai.js` and `server/src/services/live.js`. It uses the `gemini-2.5-flash` model when `GEMINI_API_KEY` is configured.

| AI use | Context provided | Constraint / fallback |
|---|---|---|
| Commentary enhancement | Fields from the persisted delivery | Prompt requests one sentence using only supplied delivery facts; call is asynchronous; existing commentary remains if the call fails |
| Chat moderation | Submitted chat text and moderation policy | Baseline blocked-term filter runs locally; Gemini classification is optional. In current code, if Gemini is unavailable or no valid classifier result is returned, text not caught by the baseline filter is allowed |
| Ask the Match | Question plus server-computed match facts | Route first builds deterministic answers for supported question categories; optional Gemini may rephrase using only those facts; unsupported question categories receive a fixed refusal-style answer |

The model is not the source of truth for scores. MongoDB delivery records and server-side calculations are the source of truth. The current Gemini moderation fallback is intentionally documented because it is not equivalent to a complete moderation classifier; production deployment should consider a fail-closed policy or a stronger independent moderation layer.

## 7. Security and configuration

- `JWT_SECRET`, `MONGODB_URI`, `GEMINI_API_KEY` and `ADMIN_EMAIL` are server-only configuration.
- Never place secrets in Vite `VITE_` variables; Vite exposes those values in the client bundle.
- `CLIENT_URL` is an exact origin allowlist used by the current CORS middleware. Multiple origins may be comma-separated. An origin includes scheme and hostname, not a route path.
- Use HTTPS for REST and WSS for WebSocket in production.
- Keep `.env` files out of Git. Sanitize `.env.example`; it must contain placeholders, never working credentials.
- If a credential has been committed, rotate it and clean the repository history before public submission. A follow-up deletion commit does not erase the secret from earlier commits.
- Chat requests are limited to five per user per ten seconds by the current API limiter.

## 8. Known limitations and scaling path

1. **Single-instance realtime:** WebSocket subscribers live in a process-local `Map`. Multiple API instances will not automatically broadcast to each other's clients.
2. **No load-test evidence bundled:** The repository does not prove 100,000 concurrent fans or sub-second delivery fanout at that scale.
3. **Synthetic match feed:** The simulator is random demo data and must not be described as an official sports data integration.
4. **First-innings prediction settlement:** Current settlement logic is written around innings 1; multi-innings support needs explicit query scoping and tests.
5. **AI moderation fallback:** If Gemini is unavailable, only the local baseline blocked-term filter is guaranteed by current code.
6. **Replay query cap:** The REST history endpoint returns at most 500 records per request; clients needing more history should page by sequence.
7. **Operational resilience:** Production should add structured logs, monitoring, database backup policy, health/readiness separation, and deployment smoke tests.

### Scale-out evolution

```mermaid
flowchart LR
    C1[Client group A] --> LB[Load balancer]
    C2[Client group B] --> LB
    LB --> API1[API / WS instance 1]
    LB --> API2[API / WS instance 2]
    API1 <--> BUS[(Redis Pub/Sub or Stream)]
    API2 <--> BUS
    API1 --> DB[(MongoDB replica set)]
    API2 --> DB
```

A multi-instance design should publish each committed delivery to a shared event transport, preserve a single authoritative sequence per match, make consumers idempotent, and retain MongoDB replay as the recovery path. Add integration tests and load tests before claiming the scale-out design is operational.

## 9. Verification plan

Before submission or production release, record evidence for:

- Signup, login, JWT-protected routes and admin role enforcement.
- Health endpoint and database connectivity.
- Correct scoring with singles, boundaries, wides, no-balls and wickets.
- WebSocket initial subscription, reconnect replay, no sequence gaps and no duplicate events.
- Prediction duplicate prevention, over lock and point settlement.
- Chat rate limit and moderation outcomes with Gemini enabled and disabled.
- Ask the Match supported/unsupported questions and refusal behaviour.
- Mobile, tablet and desktop layouts plus keyboard/screen-reader checks.
- CORS, HTTPS/WSS, and signup/login in a private browser session.
- Build/test output and measured fanout/load results.

Only mark a check as passed after capturing the command output or reproducible manual evidence.

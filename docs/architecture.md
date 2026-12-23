# Architecture notes

```text
React client
  ├── REST: auth, matches, history, predictions, chat, Ask the Match
  └── WebSocket: /ws?matchId=demo&since=<last-seq>
             │
Express API + WebSocket server
  ├── JWT auth / server role checks
  ├── scoring and prediction services
  ├── async AI commentary (optional Gemini)
  └── MongoDB source of truth
```

MongoDB stores users, matches, delivery events, predictions and chat. The ball sequence is unique per match. On reconnect, the socket registers a temporary live buffer first, queries stored balls after the supplied sequence, sends history in sequence order, and drains buffered events not already replayed. This ordering avoids the gap between history fetch and live subscription.

The scoreboard derives runs, wickets and legal balls from persisted delivery events. A wide or no-ball is an event but does not increment the legal-ball counter. The simulator is a demonstration feed only.

For horizontal scaling, replace the process-local socket registry with Redis Pub/Sub (or a durable stream) and use a shared event ID/sequence. Add indexes and load tests based on the chosen database topology.

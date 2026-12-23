# Judge walkthrough

1. Open the dashboard and confirm the demo feed advances automatically.
2. Open the same match in a second browser. Confirm both receive the same sequence of deliveries.
3. Disconnect one browser, wait for several balls, reconnect it, and confirm it replays missed sequence numbers before continuing live.
4. Create two fan accounts. Submit predictions for a future over, then verify a second prediction for the same over is rejected.
5. Send more than five chat messages within ten seconds and verify rate limiting. Try a blocked abusive phrase and verify HTTP 422.
6. Ask about score, run rate, wickets and boundaries. Ask an unrelated question and verify the assistant declines to invent an answer.
7. Configure `ADMIN_EMAIL`, create that account, and verify the admin-only simulate route is unavailable to ordinary fans.

Use the browser network panel and API responses to show sequence numbers and server-side enforcement. Clearly tell judges that the match feed is simulated.

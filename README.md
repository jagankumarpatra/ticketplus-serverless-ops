# TicketPlus Serverless Operations

The package and CI workflow are development scaffolds. Their checks validate the scaffold; the service functionality is still to be implemented.

## Split-pay expiry and refunds

The QStash-signed `POST /api/cron/sweeper` invokes the booking service sweep, then retries due Razorpay refunds with a stable per-payment idempotency key. Configure both QStash signing keys, `QSTASH_SWEEPER_URL` (the exact public endpoint URL), the booking URL and internal token, and the Razorpay test credentials. Configure live credentials before processing live refunds. Create a QStash schedule for the endpoint every five minutes after deployment. The worker marks a refund complete only after Razorpay reports it as processed.

Order creation, captured-payment verification, separate test/live webhook validation, and the Gemini concierge are implemented. `POST /api/payments/order` and `POST /api/payments/verify` require a Bearer JWT and `Idempotency-Key`; both use `REDIS_URL` for the short processing lease. Checkout amounts and modes come from booking-service, not the client. Each deployment must configure QStash, Redis, JWT/internal tokens, Gemini, and Razorpay credentials. Guest payments always use test mode. Live keys must include their matching webhook secret.

The provider integrations require deployment and testing with real Razorpay and Gemini test credentials before use. Never commit `.env` files or use live credentials for demo guests.

Vercel functions for Razorpay order creation/verification/webhooks, QStash sweeps and refunds, and Gemini function-calling. This service must use booking-service's internal token-protected APIs and must not receive MongoDB credentials.

## Environment

`RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET`, `RAZORPAY_TEST_WEBHOOK_SECRET`, optional `RAZORPAY_LIVE_*`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `BOOKING_SERVICE_URL`, `INTERNAL_SERVICE_TOKEN`, `JWT_SECRET`

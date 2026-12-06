# TicketPlus Serverless Operations

The CI workflow checks lint, types, tests, and the TypeScript build. Cloud-provider integration remains to be verified after deployment.

## Split-pay expiry and refunds

The QStash-signed `POST /api/cron/sweeper` invokes the booking service sweep, then retries due Razorpay refunds with a stable per-payment idempotency key. Configure both QStash signing keys, `QSTASH_SWEEPER_URL` (the exact public endpoint URL), the booking URL and internal token, and the Razorpay test credentials. Configure live credentials before processing live refunds. Create a QStash schedule for the endpoint every five minutes after deployment. The worker marks a refund complete only after Razorpay reports it as processed.

Order creation, captured-payment verification, separate test/live webhook validation, and the Gemini concierge are implemented. `POST /api/payments/order` and `POST /api/payments/verify` require a Bearer JWT and `Idempotency-Key`; both use `REDIS_URL` for the short processing lease. Checkout amounts and modes come from booking-service, not the client. Each deployment must configure QStash, Redis, JWT/internal tokens, Gemini, and Razorpay credentials. Guest payments always use test mode. Live keys must include their matching webhook secret.

The provider integrations require deployment and testing with real Razorpay and Gemini test credentials before use. Never commit `.env` files or use live credentials for demo guests.

Vercel functions for Razorpay order creation/verification/webhooks, QStash sweeps and refunds, and Gemini function-calling. This service must use booking-service's internal token-protected APIs and must not receive MongoDB credentials.

## Environment

`RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET`, `RAZORPAY_TEST_WEBHOOK_SECRET`, optional `RAZORPAY_LIVE_*`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `QSTASH_SWEEPER_URL`, `BOOKING_SERVICE_URL`, `INTERNAL_SERVICE_TOKEN`, `JWT_SECRET`, `REDIS_URL`.

For Vercel, create a separate project, select Node.js 22, set `ENABLE_EXPERIMENTAL_COREPACK=1`, and configure the production environment variables above before deploying. The package manager is pinned in `package.json`. Deployments are triggered by the opt-in GitHub Actions workflow after CI. Disable separate Git auto-deploys to avoid bypassing CI. `GET /api/health` checks only that the function is running; it does not verify Razorpay, Gemini, Redis, QStash, or the booking service. After the endpoint is deployed, configure QStash to POST to the exact `QSTASH_SWEEPER_URL` with cron `*/5 * * * *` and both signing keys. Create only one schedule, then verify signed deliveries and test-mode refunds. Live credentials are optional and should remain unset until separately configured. See the [deployment guide](https://github.com/jagankumarpatra/ticketplus-web/blob/main/docs/deployment.md).

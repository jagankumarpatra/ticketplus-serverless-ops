# TicketPlus Serverless Operations

The package and CI workflow are development scaffolds. Their checks validate the scaffold; the service functionality is still to be implemented.

## Split-pay expiry and refunds

The QStash-signed `POST /api/cron/sweeper` invokes the booking service sweep, then retries due Razorpay refunds with a stable per-payment idempotency key. Configure both QStash signing keys, `QSTASH_SWEEPER_URL` (the exact public endpoint URL), the booking URL and internal token, and the Razorpay test credentials. Configure live credentials before processing live refunds. Create a QStash schedule for the endpoint every five minutes after deployment. The worker marks a refund complete only after Razorpay reports it as processed.

Payment order creation, signature verification, and webhook handlers are Phase 4 work; do not use this scaffold for live payments until those paths and deployment have been verified.

Vercel functions for Razorpay order creation/verification/webhooks, QStash sweeps and refunds, and Gemini function-calling. This service must use booking-service's internal token-protected APIs and must not receive MongoDB credentials.

## Environment

`RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET`, `RAZORPAY_TEST_WEBHOOK_SECRET`, optional `RAZORPAY_LIVE_*`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `BOOKING_SERVICE_URL`, `INTERNAL_SERVICE_TOKEN`, `JWT_SECRET`

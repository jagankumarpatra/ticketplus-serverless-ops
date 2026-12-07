# TicketPlus Serverless Operations

**[Open the live TicketPlus app ↗](https://ticketplus-serverless-ops-fh7d.vercel.app/)**

### External integrations, isolated from the booking core

Vercel functions handle Razorpay payment operations, signed scheduled sweeps and Gemini concierge requests. Booking remains the owner of booking state; this service uses its token-protected internal APIs and does not require MongoDB credentials.

```mermaid
flowchart LR
    G[Gateway] --> O[Serverless functions]
    O -->|trusted booking details / settlement| B[Booking service]
    O -->|orders, verification, refunds| P[Razorpay]
    O -->|concierge requests| AI[Gemini]
    Q[QStash signed schedule] -->|sweep| O
    O -->|processing lease| R[(Redis)]
```

| Flow | Responsibility |
| --- | --- |
| Checkout | Create orders from trusted booking amounts; verify captured payments before settlement. |
| Webhooks | Validate provider webhook signatures for the configured payment mode. |
| Expiry and refunds | Signed sweeper calls booking expiry, retries due refunds using stable per-payment idempotency keys and records completion after provider processing. |
| AI | Concierge integration through Gemini. |

**Verification status:** Creating a test order has worked; a complete test payment and actual provider refund have not been verified. The deployed AI has returned an unavailable response. A health endpoint confirms only that the function responds, not that providers are working.

## Configure and check

Use the variables in `.env.example`: Razorpay test credentials and webhook secret, Gemini configuration, QStash signing keys and exact sweeper URL, booking URL, internal/JWT secrets and Redis URL. Keep live credentials unset unless intentionally configured. Do not commit secrets.

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Use Node 22 and the pinned pnpm version. QStash should target the exact deployed sweeper URL on a five-minute schedule; verify signed deliveries and provider-side outcomes in the target environment.

---
[TicketPlus architecture & repositories](https://github.com/jagankumarpatra/TicketPlus) · [Master specification (PDF)](https://github.com/jagankumarpatra/TicketPlus/blob/main/docs/TicketPlus_Project1_Master_Specification_v4.pdf) · [Deployment guide](https://github.com/jagankumarpatra/ticketplus-web/blob/main/docs/deployment.md)

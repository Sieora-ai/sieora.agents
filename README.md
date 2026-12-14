# Sieora

Sieora is a multi-tenant portal for billing and collections. Accounting practices and SMEs sign in, connect a ledger and a mailbox, set guardrails, and approve collection reminders. **GoFlow BPO is tenant 1.** Sample Accounting Practice is tenant 2, so the same shell can show that one tenant never sees the other's invoices.

Billing & Collections is the active agent. Outbound agents have a slot in the same shell for later, without changing tenant isolation.

## Quick start

```bash
npm install
npm run setup
npm run dev
```

Open http://localhost:3000 and sign in with a seeded user:

| Sign-in | Sees |
| --- | --- |
| `demo@sieora.example` | GoFlow BPO and Sample Accounting Practice |
| `ops@goflowbpo.example` | GoFlow BPO only |
| `books@samplepractice.example` | Sample Accounting Practice only |

`npm run setup` copies `.env.example` to `.env` when needed, creates the SQLite database, and seeds both tenants. No QuickBooks, Gmail, or model API key is required. The sandbox connector and the template drafter run locally.

## What the seed shows

GoFlow BPO invoices are due on receipt. Some customers are past their usual pay date and have a reminder waiting. Others are still inside the window they normally pay in, so nothing is queued. One customer is VIP and stays on manual review. One invoice is disputed. One is paused after a promise to pay.

Sample Accounting Practice has different customers, invoice numbers (`ACP-`), and a different grace buffer.

## Screens

The agent switcher sits in the sidebar.

- **Billing & Collections**
  - Connect & Sync (`/agents/ar/connect`) — QuickBooks Online, Xero, Sage, Gmail, and Microsoft 365. Sandbox connect works immediately. Read-only sync refreshes profiles and the queue. QuickBooks native reminders are called out so customers are not emailed twice.
  - Guardrails (`/agents/ar/guardrails`) — grace buffer, email gaps, cadence, the 14-day unedited-approval meter (target 95%), and each customer's learned pay pattern, confidence, VIP flag, and override.
  - Approval inbox (`/agents/ar/inbox`) — open AR, truly past the usual pay date, held inside the normal window, and VIP/manual. Approve, edit & approve, or skip. Edits are stored as regression cases. Simulate a client reply to run triage.
  - Audit log (`/agents/ar/audit`) — syncs, guardrail decisions, approvals, edits, replies, and kill-switch changes.
- **Outbound agents** (`/agents/outbound`) — coming soon. Same sign-in and tenant boundary.

The kill switch in the header blocks every new queue and every send for the active tenant.

## Engines

Pure TypeScript modules in `src/lib/engines`, covered by Vitest:

- **Payment profiler** — median days-to-pay, slowest days-to-pay, and confidence (`high` at 3 or more paid invoices in 12 months, otherwise `low`). Effective trigger date is `max(due date, issue date + median days + grace business days)`. Low confidence falls back to the due date unless a customer override says otherwise. A reminder is never drafted before the customer's usual pay date unless that override is explicit.
- **Guardrails**, in order: kill switch, invoice state, usual pay date, VIP (manual review, never auto-queued), frequency (default 7 days on the same invoice and 1 email per customer per day), capability boundary. Write-offs, credit notes, and bank payments are not actions on this path. Accounting connectors expose read methods only.
- **Drafter and supervisor** — Amazon Bedrock (Ergo, then Claude), Anthropic, or OpenAI when configured, otherwise a deterministic template. The supervisor checks tone, the invoice number, the amount, and blocks threats, discounts, credit notes, and bank details. A model draft that fails is replaced by the template.
- **Reply triage** — proof of payment pauses 5 business days for a cash match; a dispute stops reminders; a promise pauses until the promised date plus one business day; out of office defers until the return date; unknown goes to a person. Sieora does not auto-reply.

Business days skip weekends and the South African public-holiday set in `src/lib/engines/holidays.ts`. Pass a different holiday set into the engines to override it.

```bash
npm test
```

## Environment

See `.env.example`.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLite for local dev (`file:./dev.db`, resolved from `prisma/`). Postgres URL in production. |
| `LLM_PROVIDER`, `BEDROCK_ERGO_MODEL_ID`, `BEDROCK_CLAUDE_MODEL_ID`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Optional. `LLM_PROVIDER=bedrock` calls Amazon Bedrock with the AWS task role. Empty keys and no Bedrock provider use the template drafter. |
| `NANGO_SECRET_KEY`, `NANGO_HOST` | Optional Nango token lookup. Sandbox connections do not need it. |
| `QBO_*`, `GOOGLE_*`, `XERO_*`, `SAGE_*`, `MS_*` | Live OAuth. Unset, the Connect screen still offers the sandbox. |

For Postgres, change the Prisma datasource provider from `sqlite` to `postgresql`, set `DATABASE_URL`, then run `npx prisma db push && npm run db:seed`. Status fields are strings so the same models work on both databases.

Every business table has `tenant_id`. Application reads and writes go through `createTenantStore`, which rejects a missing tenant id and puts `tenant_id` on every query.

## Deploy

Use Postgres. SQLite on an ephemeral disk will lose data on restart. The Docker image rewrites the Prisma provider to `postgresql` during build. Local `npm run dev` and CI stay on SQLite.

### Fly.io (Johannesburg)

```bash
fly launch --no-deploy --copy-config
fly secrets set DATABASE_URL="postgresql://..." ANTHROPIC_API_KEY="..." 
fly deploy
fly ssh console -C "npx tsx prisma/seed.ts"
```

`fly.toml` uses region `jnb` and checks `/api/health`. The image expects a Postgres `DATABASE_URL`.

### Railway

The included `railway.toml` builds the Dockerfile and checks `/api/health`. Set `DATABASE_URL` and the OAuth or model keys in the service variables. Seed once with `npx tsx prisma/seed.ts`.

### AWS Cape Town (`af-south-1`)

The container runs on ECS Fargate behind an Application Load Balancer, with a scheduled Fargate worker, RDS Postgres, and Secrets Manager. App Runner is not used: it is not available in `af-south-1`, and AWS has closed it to new customers. The CDK app in `infra/` is not applied from this repository. See [DEPLOY.md](DEPLOY.md) for the account, domain, and secrets to provide before the first deploy. The health check path is `/api/health`.

The web container runs `prisma db push` and then `npm start`. Seed is a separate one-off task (`seed`) so a restart does not duplicate demo history.

## Safety

- New reminders are drafted for approval. Autonomy stays off unless a tenant turns it on, and auto-send still requires the 95% unedited threshold, a passed supervisor check, a draft-and-send mailbox, and the kill switch off.
- Sandbox sends are recorded in Sieora. They are not delivered.
- Disconnecting a ledger does not delete imported invoices.
- Demo sign-in is the seeded user list. Replace it with your identity provider before a real practice uses the portal.

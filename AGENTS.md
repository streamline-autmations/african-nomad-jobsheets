# AGENTS.md

Internal job-costing app → Supabase → QuickBooks Online (`api/qbo/*`, NSA's real
company) and QuickBooks Desktop (`bridge/`, polled by Web Connector — no push possible).
**This repo is public.**

## Commands
- `npm run check` — typecheck (3 tsconfigs) + lint + all tests + build. Must pass before commit.
- `npx vitest run src/lib/feeCalculations.test.ts` — fastest money-logic check.

## Invariants — breaking one is a bug even if tests pass
1. Components never import Supabase; all DB access goes through `src/lib/`.
2. All VAT/fee/rebate math lives in `src/lib/feeCalculations.ts`. Nothing re-implements it.
3. The two Excel-fixture tests in `feeCalculations.test.ts` are the spec. Never change their
   expected values to make a change pass — stop and ask.
4. Sibanye 2.5% is a COST on the VAT-inclusive total, taken before the 10% fee. It never
   appears as a discount on client paperwork. (DB column is still named `sibanye_discount`.)
5. QuickBooks records are only created by an explicit staff action (approve, create quote,
   push). No background job, cron or automation creates them on its own.
6. QBO pushes write to NSA's live books. Any code path that creates a QBO document must
   first check `nsa_quotes.qbo_estimate_id` / `qbo_invoice_id` and never create a second one.
7. Client-facing NSA documents never show African Nomad's name, logo or details.

## Database
- Schema change = new `supabase/migrations/YYYYMMDDNNNN_name.sql`. Never edit an applied one.
- The live DB is production with no auth wall. Show the migration and get approval before
  applying; delete any test rows you create.
- Writes that must stay consistent go in one Postgres RPC using `SELECT … FOR UPDATE`.

## Secrets & publishing
- `VITE_*` is shipped to the browser. Service-role key and QBO secrets: `api/` and `bridge/` only.
- Never commit `.env*`, client PDFs/XLSX, or anything under `docs/private/`.

## Before finishing
- Run `npm run check`; report failures verbatim.
- Changes to money, invoices, QBO/QBD sync or OAuth get an independent review before commit.

## Read on demand
- `docs/private/business-rules.md` — before changing fees, NSA documents, approval or sync flow.
- `docs/private/status.md` — current work and open decisions.

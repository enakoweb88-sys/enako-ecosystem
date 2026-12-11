# OTC daily trade operations

The OTC Cash application adds a role-gated Daily Trades dashboard with three connected records: trades, payments, and daily reconciliation snapshots. It is separate from ENAKO OS.

## Roles and sign-in

- Cash roles remain server grants keyed by immutable `CashUser.id` in `CASH_ACCESS_GRANTS`.
- `ceo@enako.com` is the existing CEO Cash identity. The COO must use a different email and its own Cash account, password and `coo` role grant. The CEO keeps the existing executive dashboard, while the COO lands on a separate COO Dashboard for OTC trades, settlements and reconciliation.
- `support@enako.cm` is an approved Cloudflare Access identity for Cash accounts granted as `administrator`, `ceo`, or `coo`; it does not replace those accounts' Cash login emails or passwords. Add it to the Cloudflare Access Allow policy for the site and any more-specific API application.
- `ceo`, `coo`, and the existing `administrator` role can view and manage all OTC trades, correct or void entries with a reason, verify records, view payment receipts, and close a business day. The COO role has no access to the legacy CEO Cash pages or collections.
- `operations` can register trades and payments and view records created by that account. `accountant` can view all records and receipts and verify trade/payment evidence. They cannot create or correct transactions.
- The UI role is never an access grant. The backend checks the session's current account-ID grant on every request.
- No default password is stored in source or generated for production. Set or reset account passwords through the approved Cash account provisioning process.

## Trade and payment behavior

- The trade form calculates `totalXaf = volume × rateXaf`, rounded to two decimal places. An optional first payment is saved atomically with the trade.
- SELL payments count as received inflow and reduce client receivables. BUY payments count as paid outflow and reduce amounts owed to counterparties.
- Later payments attach to the original trade, cannot exceed its remaining balance, and retain their own timestamp, method, reference, uploader, verification state, and optional private receipt.
- Settlement is derived as unpaid, partially paid, or settled. Evidence verification remains independent of settlement status.
- Trade corrections capture old and new values plus a required reason. Payments are never edited or deleted; a correction voids a payment with a reason and the replacement is recorded as a new payment. A trade cannot be voided while it has active payments.
- Each registration, payment, correction, verification, void, and close creates an audit event with actor and server timestamp. Day close stores summary totals and the open-trade balances as a dated snapshot; a business date can be closed only once. New entries cannot be backdated into a closed date, and corrections or voids cannot rewrite a closed date's ledger.
- Business-day cutoffs use `Africa/Douala`. The dashboard reports buy/sell volume by asset, actual payment inflows/outflows, and open receivable/payable balances.
- Receipts are stored in the private Cash document table. The document endpoint checks the signed Cash session and allows CEO, COO, accountant, or the payment's uploader; other Cash roles cannot retrieve it.

## Release sequence

1. Review and apply `apps/backend/prisma/migrations/20261211000100_cash_otc_operations/migration.sql` using the established privileged database migration process. The API runtime does not apply migrations at startup.
2. Deploy the backend change to the `backend` repository's configured branch after the migration is present.
3. Publish `apps/cash/edge/access-proxy.mjs` to the existing `enako-cash-api-proxy` Worker. Its path allowlist now includes `cash-otc`.
4. Add `support@enako.cm` to the Cloudflare Access Allow policy covering the Cash site and API, then deploy the Cash frontend to the existing `cash` site. It uses the same `https://enakootc.com/api/v1` API path and signed Cloudflare Access assertion.
5. Confirm the CEO Cash account exists, has a known password, and its immutable account ID is granted as `ceo` (or retain its current `administrator` grant). Create the separate COO Cash account using a distinct email provided by the business, grant its immutable account ID as `coo`, and set its password through the approved provisioning process. Keep passwords outside Git and source code.
6. Confirm trade registration, partial and final settlement, private receipt viewing/downloading, verification, correction/void audit entries, and day-close snapshot from authorized accounts.

The new tables use RLS, deny `PUBLIC`/browser roles, and grant table access only to the backend runtime database role. The application applies record and receipt authorization in its API layer.

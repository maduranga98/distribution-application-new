# Pilot readiness: what was tested, found and fixed

This page records the hardening pass before the demo and the first pilot. No features were added.

## What now guards the system

| Area             | Check                                                                                                   | Command                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| End to end       | 16 Playwright tests, principal and direct mode, against the emulators, with a fake SMS provider         | `npm run e2e`                                          |
| Security rules   | 108-test role matrix (every collection × every role), forbidden reads and writes, plus per-module tests | `npm run test:emulator`                                |
| Functions        | Unit tests (596) and emulator tests, including the demo seed                                            | `npm --prefix functions test`, `npm run test:emulator` |
| Web app          | Unit tests (1,204) and the Firestore index check (142)                                                  | `npm test`                                             |
| Bundle           | First screen 257 KB gzipped, budget 400 KB                                                              | `npm run build && npm run check:bundle`                |
| Continuous check | `.github/workflows/ci.yml` runs all of the above on every pull request                                  |                                                        |

## Defects found and fixed

Most serious first.

| #   | Defect                                                                                                                                                                                                    | Fix                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **A distributor could not save or import customers.** Every customer write also appends an audit entry, and the rules allowed only owner and manager to write the audit log. Found by the end-to-end run. | `auditLog` create now also allows a distributor, only for entries carrying its own `distributorId`. Three rules tests cover allow and deny.                                            |
| 2   | **Firestore triggers could not run in the emulator ("default Firebase app does not exist").** `ensureApp` tested `getApps().length`, which is not reliable across module copies.                          | `ensureApp` now asks for the default app and initialises it only when that throws. Triggers run in the end-to-end tests.                                                               |
| 3   | **The dispatch SMS always said "Rs. 0.00".** It read `bill.total`, but bills store `totals.total`. The test fixture used the wrong shape, so the unit test hid it.                                        | Reads `totals.total`; fixture corrected; the end-to-end test asserts "Rs. 2,124.00" in the message text.                                                                               |
| 4   | **Dispatch and queued SMS triggers promised a retry but had none.** The comment said "throw so the event is retried" with `retry` off, so one gateway error lost the message.                             | `retry: true` on both. The log id is fixed per order and messages are claimed with a lease, so a retry never sends twice.                                                              |
| 5   | **Company settings were not validated by the rules.** A client with the owner role could write a VAT rate of 5000 or negative payment terms.                                                              | `validSettingValues()` in the company update rule: VAT 0–100, terms 0–365, discount cap 0–100, thresholds, credit mode, booleans.                                                      |
| 6   | **The reserved distributor id `self` and the `isSelf` flag could be created or changed by a client**, which could make a principal-mode distributor look like the company's own stock.                    | Create refuses id `self` and the `balance` and `isSelf` keys; update cannot change either. Tests added.                                                                                |
| 7   | **Three callables validated by hand** (GRN actions, company mode, stock recalculation), with inconsistent errors.                                                                                         | Zod schemas (`grn/schemas.ts`, `companyMode.ts`, `recalcBalances.ts`) through the same `parseInput` as the others.                                                                     |
| 8   | **Unexpected errors in callables reached the user with internal detail, and left no structured log.**                                                                                                     | `callable()` wrapper on every callable: one JSON log line (function, company, user, role, duration, outcome, document ids); unexpected errors become a generic "Something went wrong". |
| 9   | **Triggers had no structured log** to tie a failure to a company and document.                                                                                                                            | `logTrigger` in the stock, invoice, order and SMS triggers.                                                                                                                            |
| 10  | **A crash in a page blanked the whole app**, and missing Firebase settings gave a white screen.                                                                                                           | Error boundary around the app and each route, router error screen, global error handlers, and a start-up screen that names what is missing.                                            |
| 11  | **The first screen was 583 KB gzipped (one 2 MB chunk).**                                                                                                                                                 | Every page lazy-loaded, Firebase and React split into vendor chunks: 257 KB. `check:bundle` enforces 400 KB and runs in CI.                                                            |
| 12  | **The line chart crashed with duplicate keys when every value was zero** (an empty company's overview).                                                                                                   | Ticks keyed by position.                                                                                                                                                               |
| 13  | **A platform admin had no page to land on** (no company, so the role guard looped).                                                                                                                       | Platform console route and guard (merged with the console from main); the role guard sends a company-less platform admin there.                                                        |
| 14  | **No backup, no restore procedure, no way to rebuild derived data in one go.**                                                                                                                            | `nightlyFirestoreExport`, `docs/BACKUP-RESTORE.md`, `npm run recalc:all` (stock, balances, totals).                                                                                    |
| 15  | **The emulator wrote `functions/.env.local` with `SMS_PROVIDER=dialog`**, overriding the fake provider the end-to-end test needs.                                                                         | `functions/.env.demo-distribution` (read only for the demo project id) sets the fake provider, which is ignored outside the emulator.                                                  |
| 16  | **A bulk load of stock movements could be refused for lack of stock** and then never applied, because a refused movement gets a permanent marker. Found while writing the demo seed.                      | Not a defect of normal use (a person works in order). The seed writes and applies its movements in three ordered phases. Documented in the seed.                                       |

Reviewed and left as they are (recorded in `docs/SECURITY.md`): a rep can read its own distributor's `balance`; every role of a company reads the company document (no secrets in it); `returns` and `attendance` creates check ownership but not every field; two screens (`useBalanceCustomers`, `useOpenings`) read a whole filtered set rather than a page, which is fine at pilot size and worth watching past a few thousand customers.

Indexes: all 91 queries used by the app and the functions (71 in the browser, 20 in functions) have a composite index or need none; no full collection scan is used for a list. Older indexes from a previous app were left alone because the Firebase project may be shared.

## Demo

`npm run seed:demo -- --emulator` or the platform admin's **Reset demo data** button: 3 distributors, 60 products, 300 customers, a month of orders with bills, GRNs, stock movements and payments (paid, part paid, overdue). After the seed, distributor balances and stock are checked against the plan by the emulator test.

## Before the pilot starts

1. Do the one-time setup in `docs/BACKUP-RESTORE.md` and confirm the first night's export exists.
2. Register the SMS sender ID (README, "Registering the SMS sender ID") and set the SMS values in `functions/.env.<project-id>`.
3. Rehearse a restore into a scratch project once.
4. Create the platform admin and the company, then walk the go-live check in the README.
5. Watch Cloud Logging for `outcome="error"` for the first week.

## Credit control and cheques: what is in, and what is not

**In.** Credit hold (`setCreditHold`, enforced in the invoices create rule and mirrored in `functions/src/finance/creditCheck.ts` and `src/lib/creditHold.ts`), daily `checkCreditRisk` (notification only, never sets a hold; breaks promises whose date passed with the balance not reduced), follow-ups, the Credit tab, the reminder SMS (`credit.reminder`, one message per shop, cost preview at the Settings rate), cheque deposit slips (`createChequeDeposit`), bounce charges and the daily `chequeReminders`.

**Rep app contract.** A sale invoice must carry `paymentType` (`cash` or `credit`). A credit sale to a shop on hold is refused when `creditLimitMode` is `block`; in `warn` mode it is accepted only with `creditOverride.reason`. Cash sales and returns are never blocked by a hold.

**Skipped, on purpose.**

- _Send statement link_ on StatementPage: no public link mechanism exists in the repo (every read goes through signed-in claims and the rules), so there is nothing safe to link to. Statements stay print/PDF. Revisit when a signed, expiring link function exists.
- _SMS opt-out and quiet hours_: neither setting exists today, so the reminder SMS cannot honour them. Add `smsOptOut` on the customer and quiet hours in the SMS settings, then check both in `runSendCreditReminders` before queuing.
- _Distributor profile registry_ (`DistributorProfile`, `profileTabs.tsx`, `/my-business`): not present in this repository. The Credit and Cheques tabs are added to `DistributorDetailPage` in its existing style; moving them into a registry later is a one-line change per tab.
- _Deposit slip route_ is `/payments/cheques/deposits/:id` (the cheques register lives under `/payments/cheques`).
- _Index to deploy_: `chequeDeposits (distributorId, createdAt desc)` was added to `firestore.indexes.json`.

## Market returns and claims: what is in, and what is not

**In.** `marketReturns` (created by the rep app as a 'collected' fact), `receiveMarketReturn`, `inspectMarketReturn` (resell, claim, destroy, back to supplier, with the shop credit) and `submitClaim` in `functions/src/marketReturns`; the Market returns page (`/market-returns`), return and claim detail pages, the printable claim form and the Returns profile tab. Goods wait in `ret_{distributorId}` (a tracked location that is never sold from) until inspected. A shop credit is a `credit_note` balance adjustment (negative amount) written only by `inspectMarketReturn`, once, under the id `mr_{returnId}`; clients cannot create one.

**Contract for the other apps.** The rep app posts the collection from `cust_{customerId}` to `ret_{distributorId}` (type `return`, refType `marketReturn`), never to `{vehicleId}_returns`, and creates the document with the shape in `firestore.rules`. The company app's `decideClaim` must write the company's credit note as a `credit_note` adjustment against the distributor, and set `creditNoteNo`, `approvedValue`, `decidedAt`, `decisionNote` and the claim `status` on `marketClaims`.

**Skipped, on purpose.**

- _Company decision and settlement_ (`decideClaim`, the write-off from `ret_` when the company takes the goods back): belong to the company pack, not built here. The claim page shows the credit note and approved value once those fields exist.
- _Short receipts_: when less arrives than the rep collected, the difference stays in `ret_` and is flagged on the return. Inspection works on the received quantity only.
- _Returns value card on the distributor overview_: part of the overview work, not this module.

## Cash book and expenses: what is in, and what is not

**In.** The cash book (`/cashbook`, and a Cash book tab on the distributor profile): a day (opening cash, entries grouped by kind with a running total, closing cash, the counted difference) and a month (collections, expenses by category, net). Entries are written only by functions, each under a deterministic id `{kind}_{refId}`, so a retried trigger writes it once. `recordBankDeposit` (idempotent by `requestId`) and `closeCashDay` are the two callables. Expenses are create-only for the distributor, with an optional receipt photo (`expenseReceipts/{distributorId}/…` in Storage); a mistake is put right with a reversing expense. The Expenses and Cash summary reports are in the reports list.

**One rule worth knowing.** Cash a rep collects enters the book at the day closing, as `handover_in` with the amount the distributor counted in; cash the distributor's own office takes enters as a `collection` when the payment is recorded. A payment with a `repId` is never also a collection, so the same cash is not counted twice. Cheques never enter the book. A cash payment that is cancelled or bounced writes a reversing `adjustment` entry.

**Skipped, on purpose.**

- _Opening cash entry_: the book starts at zero. The `opening` kind is read and shown, but nothing creates it yet; add a small callable if a distributor needs to start with cash in hand.
- _Day lock_: closing a day records the count; it does not stop later entries dated on that day.
- _Direct mode_: the cash book works the same for the single `self` distributor.

## Reports, targets and the distributor home: what is in, and what is not

**In.** Monthly sales and Rep performance reports (dailyStats only), a month filter on Sales by product, targets (`/team/targets`, `target.write`, distributor only), the distributor home with twelve cards, and a Distributor statement PDF. All printable PDFs now open through one helper (`src/lib/pdfOpen.ts`). Web and functions vocabularies (`parseLocation`, movement types, adjustment types, payment statuses) are checked against each other in `src/lib/webFunctionsParity.test.ts`. The security matrix now covers `cashbook`, `marketClaims`, `cashHandovers`, `chequeDeposits`, `repShortages`, `marketReturns`, `expenses`, `stocktakes` and `targets` for every role.

**Test counts at this point.** Web unit 1,204; rules suite 665 passing (all Firestore files; `storage.rules` needs the storage emulator); index check 142.

**Known gaps.**

- There is no Sales by shop report and no per-shop daily stats, so the month filter is on Sales by product only.
- Shops visited counts one visit per rep, shop and day from the day the counter shipped; older days show 0. Market return value for older days needs `npm run rebuild:market-returns`.
- Staff cannot write targets (`target.write` is distributor only); they read them in Rep performance.
- The scripted end-to-end flow for prompt 11, the direct-mode copy of it, the concurrency tests, the extended demo seed and the 500-row pagination tests are **not written yet**. `decideClaim` does not exist in the repository; the company pack must write the credit note as described in `docs/DISTRIBUTOR-VIEW.md`.
- The functions and e2e suites need the Auth and Functions emulators and were not run in the authoring environment.

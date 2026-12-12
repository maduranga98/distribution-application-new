# Security model

Identity comes only from Firebase Auth custom claims: `{ companyId, role, distributorId, vehicleId }`, plus `platformAdmin` for the platform operator. Claims are set by Cloud Functions when a user is created. A client never sends an id that the server trusts.

Everything lives under `companies/{companyId}/...`. A user can reach only the company in their claim. A distributor can reach only documents with their own `distributorId`.

The tests are the source of truth for this page:

| What                                  | Where                                            |
| ------------------------------------- | ------------------------------------------------ |
| Every collection × every role (read)  | `tests/rules/security-matrix.rules.test.ts`      |
| Server-only collections refuse writes | same file, "write matrix"                        |
| Forbidden writes (derived, status)    | same file, plus the per-module `*.rules.test.ts` |
| Callable role and tenant checks       | `functions/src/**/*.emulator.test.ts`            |

Run them with `npm run test:emulator`.

## Roles

| Role          | Sees                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------- |
| `owner`       | The whole company.                                                                          |
| `manager`     | The whole company (cannot do owner-only actions such as recalculating a balance).           |
| `store`       | Products, stores, GRNs, orders, pick lists, stock and stock errors. No money, no customers. |
| `distributor` | Its own distributor, customers, bills, payments, GRNs, orders, stock and stats.             |
| `rep`         | Its own distributor's customers, routes, stock and its own bills and payments.              |
| `platform`    | `platformAdmin` claim only. Creates companies and resets the demo. No company.              |

## Collections: who reads, who writes

`C` is a client write (create, and update where the collection allows it). `F` means only Cloud Functions write it. Nothing is ever deleted by a client: `allow delete: if false` on every collection. Anything not listed is closed to all clients.

| Collection (under `companies/{id}`)                    | Read                                                            | Written by                                                                                                                                                                                        |
| ------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (company document)                                     | every role of the company                                       | C: owner, manager, settings only. `mode`, `plan`, `smsSenderId` and `active` cannot change from a client. Values are range-checked (`vatRate` 0–100, terms 0–365 days, ...).                      |
| `users`                                                | owner, manager; a distributor sees own users; a rep sees itself | F (createUser, updateUser, setUserActive)                                                                                                                                                         |
| `products`, `categories`, `brands`                     | every role                                                      | C: owner, manager                                                                                                                                                                                 |
| `priceLists`, `priceLists/*/items`                     | every role                                                      | C: owner, manager                                                                                                                                                                                 |
| `products/*/priceHistory`, `priceLists/*/priceHistory` | owner, manager                                                  | C: owner, manager, append only, shape checked                                                                                                                                                     |
| `stores`                                               | every role                                                      | C: owner, manager                                                                                                                                                                                 |
| `distributors`                                         | owner, manager, store, that distributor, its reps               | C: owner, manager. `balance` and `isSelf` can never be written; `self` is reserved for direct mode                                                                                                |
| `vehicles`, `routes`                                   | owner, manager, that distributor (reps read)                    | C: owner, manager, that distributor for its own                                                                                                                                                   |
| `repCounters` and `blocks`, `devices`                  | owner, manager, that distributor                                | F (invoice number blocks)                                                                                                                                                                         |
| `customers`                                            | owner, manager, that distributor, its reps                      | C: owner, manager, that distributor for its own. `balance`, `lastBillAt` and `distributorId` cannot be written                                                                                    |
| `customerRequests`                                     | owner, manager, that distributor, the rep who made it           | C: a rep creates `pending_approval`; an approver moves it once                                                                                                                                    |
| `balanceAdjustments`                                   | owner, manager, that distributor                                | C: create only (opening balances, adjustments). No update                                                                                                                                         |
| `orders`, `pickLists`                                  | owner, manager, store; orders also the distributor              | F (placeOrder, advanceOrder)                                                                                                                                                                      |
| `reservations`, `reservedTotals`                       | owner, manager, store                                           | F                                                                                                                                                                                                 |
| `notifications`, `smsLog`                              | owner, manager                                                  | F                                                                                                                                                                                                 |
| `grns`                                                 | owner, manager, store; a distributor sees its own once sent     | C: drafts only (owner, manager, store, or a distributor for its own). `status` changes only through sendGrn, approveGrn, rejectGrn, cancelGrn                                                     |
| `invoices`                                             | owner, manager, that distributor; a rep its own                 | C: a distributor or the rep who owns it creates its own sale and return facts (append only). A `distributor_sale` bill is F (issueBill)                                                           |
| `payments`                                             | owner, manager, that distributor; a rep its own                 | C: create only, shape checked. Customer payments by the rep or distributor that owns the customer; distributor payments by owner or manager. `status` later changes only through setPaymentStatus |
| `returns`, `attendance`                                | owner, manager, that distributor; a rep its own                 | C: rep creates its own, append only                                                                                                                                                               |
| `paymentAllocations`, `distributorLedger`              | owner, manager, that distributor                                | F                                                                                                                                                                                                 |
| `billCancellations`, `financeProcessed`                | owner, manager                                                  | F                                                                                                                                                                                                 |
| `stockBalances`                                        | owner, manager, store, that distributor, its reps               | F                                                                                                                                                                                                 |
| `stockMovements`                                       | owner, manager, store, that distributor, its reps               | C: owner, manager, store create manual movements only (checked shape), append only. Order, GRN and sale movements are F. Balances are derived from movements by a function                        |
| `stockErrors`                                          | owner, manager, store                                           | F                                                                                                                                                                                                 |
| `dailyStats`, `statsTotals`, `distributorBalances`     | owner, manager, that distributor                                | F                                                                                                                                                                                                 |
| `counters`                                             | owner, manager                                                  | F                                                                                                                                                                                                 |
| `auditLog`                                             | owner, manager                                                  | C: append only. A distributor may append entries for its own customers only                                                                                                                       |
| `statsProcessed`, `stockProcessed`                     | nobody                                                          | F (idempotency markers)                                                                                                                                                                           |
| `platform/demoReset`                                   | nobody                                                          | F (lock for the demo reset)                                                                                                                                                                       |

Cross-company access is refused everywhere: the rule on every collection starts with `sameCompany(companyId)`.

## Callable functions

Every callable is wrapped by `callable()` (`functions/src/observe/log.ts`) and does these three things in order:

1. Validates input with a Zod schema (`parseInput`). Unknown fields are rejected on the schemas that are `.strict()`.
2. Reads identity from the verified token (`readCaller` or `requirePlatformAdmin`), never from the payload.
3. Checks the role for the action and that the target belongs to the caller's company (and, for a distributor, to its own `distributorId`).

| Callable                                                                                             | Who                             | Retry-safe because                                                |
| ---------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------- |
| `createCompany`, `resetDemoCompany`                                                                  | platform admin                  | The reset holds a lease lock; a second run is refused             |
| `createUser`, `updateUser`, `setUserActive`, `resetUserPassword`, `listUserSignIns`, `assignVehicle` | owner, manager (as each allows) | A duplicate email is refused, updates are absolute                |
| `setCompanyMode`                                                                                     | owner                           | Refuses a no-op change                                            |
| `placeOrder`                                                                                         | distributor, owner, manager     | `clientRef` returns the first order                               |
| `advanceOrder`                                                                                       | by action (see README)          | Re-applying an action returns `alreadyDone`                       |
| `sendGrn`, `approveGrn`, `rejectGrn`, `cancelGrn`                                                    | by action                       | A repeat returns `alreadyDone`                                    |
| `issueBill`, `createManualBill`, `cancelBill`, `resendBillNotice`                                    | owner, manager                  | One bill per order; the finance marker is in the same transaction |
| `setPaymentStatus`, `recalcPartyBalance`                                                             | owner, manager; owner           | State machine plus processed markers                              |
| `recalcBalances`, `rebuildStatsTotals`                                                               | owner                           | Rebuilds from facts; running twice changes nothing                |
| `reserveInvoiceBlock`, `voidInvoiceBlock`, `revokeRepDevice`                                         | rep / owner, manager            | Ranges never overlap                                              |
| `sendTestSms`, `resendSms`, `retryQueuedSms`                                                         | owner, manager                  | Claimed by a lease                                                |

## Triggers

Every trigger tolerates being delivered twice. Each source event writes a marker (`stockProcessed`, `financeProcessed`, `statsProcessed`) in the same transaction as its effect. The SMS triggers use a fixed log id per order and a lease. Every trigger logs one structured line with the company and document ids.

## Accepted behaviour (reviewed, not changed)

- A rep can read its own distributor document, including `balance`.
- Every role of a company can read the company document (`settings`), which holds no secrets. SMS gateway credentials are Cloud Functions parameters in `functions/.env.<project-id>` (git-ignored) and never in Firestore.
- `returns` and `attendance` creates check ownership and scope but not the shape of every field.

## Defects found and fixed in the review

See the list at the end of the pilot-readiness summary: settings values were not validated in rules; `'self'` and `isSelf` could be spoofed on a distributor; a distributor could not save a customer (audit log write refused).

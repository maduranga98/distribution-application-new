# distribution-application-new

## Order workflow (principal mode)

Orders live in `companies/{companyId}/orders/{id}`. Clients never write them: every change goes through a callable.

| Callable       | Does                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `placeOrder`   | Creates an order (`ORD-000123` from the counter). Prices are worked out on the server from the distributor's price list. `clientRef` makes a retry safe. |
| `advanceOrder` | The only way to change status. Actions: `accept`, `sendToStore`, `confirmSet`, `bill`, `dispatch`, `reject`, `cancel`.                                   |

Status path: `placed → accepted → sent_to_store → set → billed → dispatched → grn_approved`, with `rejected` and `cancelled` allowed before `set`.
`grn_approved` is set automatically (by `system`) when the linked GRN is approved.

| Action      | Who                                                     | From                            |
| ----------- | ------------------------------------------------------- | ------------------------------- |
| accept      | owner, manager                                          | placed                          |
| sendToStore | owner, manager                                          | accepted                        |
| confirmSet  | store                                                   | sent_to_store                   |
| bill        | owner, manager                                          | set                             |
| dispatch    | owner, manager, store                                   | billed                          |
| reject      | owner, manager                                          | placed, accepted, sent_to_store |
| cancel      | owner, manager; a distributor only its own placed order | placed, accepted, sent_to_store |

Derived collections, written only by functions: `reservations`, `reservedTotals` (available = on hand − reserved), `pickLists`, `notifications`, `bills`.
Stock is reserved on accept, trimmed to the quantity set on `confirmSet`, and held until dispatch. Cancel and reject release it.

### Owner email for new orders (Trigger Email extension)

1. Install the **Trigger Email from Firestore** extension (`firebase/firestore-send-email`).
2. Set the **Email documents collection** to `mail`. Set the SMTP connection URI and the default FROM address.
3. In the dashboard, open Settings → Messaging and turn on **Email the owner about new orders** (`settings.orderEmailEnabled`).

When a distributor places an order, the function writes `mail/order_{companyId}_{orderId}` addressed to each active user with the `owner` role. The `mail` collection is closed to clients. With the setting off, or the extension not installed, orders still work and only the in-app bell is used.

### Tests

```bash
npx vitest run                                   # unit tests
firebase emulators:exec --only firestore --project demo-distribution \
  "cd functions && npx vitest run -c vitest.emulator.config.mts src/orders"
```

## Overview, reports and daily stats

The overview and every report read **precomputed** data only: one `dailyStats` document per day and scope, `statsTotals`, counts, and small indexed queries. Nothing scans a collection in the browser.

- `companies/{c}/dailyStats/{date}_{scope}` where scope is `company`, `d_{distributorId}` or `r_{repId}`. Cloud Functions keep flat counters (sales, returns, collections, bills, cash, credit, attendance, SMS) and per-distributor, product, rep, route and stock-movement maps with `FieldValue.increment`. Each source event writes a marker in `statsProcessed/{key}` in the same transaction, so a retried trigger never counts twice. Cancelling an invoice or bouncing a payment reverses its delta once.
- `companies/{c}/statsTotals/{company|d_{id}}` holds what shops and distributors owe, maintained from balance changes. **Call `rebuildStatsTotals` once (owner only) after deploying**, to include balances that existed before.
- There is no backfill of `dailyStats` for history before deployment.
- Invoices are read as `type` (`sale`, `return`, `distributor_sale`), `distributorId`, `repId` or `createdBy`, `routeId`, `total`, `paymentType`, `paidAmount`, `issueDate` or `date`, and `lines[{productId, qty, lineTotal}]`. Attendance is `{repId, distributorId, date, createdAt}`. Payments use `repId`, `method`, `status`.
- **Daily email**: turn on Settings → Messaging → Daily summary email. `dailySummaryEmail` runs at 06:30 Colombo time and writes `mail/summary_{companyId}_{date}` for the Firebase Trigger Email extension to send to the owner.
- **Reports** live in `src/features/reports/reports`. A report is a query, its columns and its own filters passed to `ReportPage`, which adds the date range, saved filters (kept in `localStorage`), the cached last result, skeletons, totals, and CSV and PDF export. Register new ones in `registry.ts`. Each is a separate chunk.
- Deploy `firestore.indexes.json` (new composite indexes) with the rules.

## Platform console (`/platform`)

The console for the platform admin (the product owner), who is the only person
who creates companies. The app never allows self-signup.

- **Access.** Routes under `/platform` open only for users with the
  `platformAdmin=true` custom claim. A platform admin has no `companyId`, so the
  company sidebar is replaced by a platform sidebar (Companies, Create company,
  Platform users). Everyone else is redirected away, and the platform
  collections (`platformCompanies`, `companyStats`, `platformAuditLog`,
  `platformUsers`) are readable only with that claim and never client-writable.
  `platformCompanyNames` (the unique-name keys) is closed to clients entirely.
- **Companies.** The list reads `platformCompanies` and `companyStats`. Counts of
  distributors and reps are recounted when one changes; invoices are counted up
  per created invoice, and a nightly job (`nightlyCompanyStats`) and the
  `refreshCompanyStatsNow` callable recount everything.
- **Create company.** A three-step wizard with a review, then the `createCompany`
  callable (platform admins only). Company names are unique (case, spacing and
  punctuation ignored) and the owner email must not already have an account. In
  `direct` mode the wizard also asks for the distributor's name and the function
  creates the `self` distributor and a default store. The owner gets either a
  temporary password (shown once) or an invite email.
- **Invite emails** are queued as a `mail/invite_{companyId}` document for the
  Trigger Email extension (see above). The reset link is also returned to the
  console, so the platform admin can send it by hand.
- **Support mode.** "Switch to company" opens `/platform/support/:companyId`, a
  read-only view fed by the `platformSupportRead` callable (Admin SDK, a fixed
  list of collections, audited). The Firestore rules are not relaxed for platform
  admins.
- **Suspension.** `setCompanyStatus` writes `companies/{id}.status`, disables every
  Auth user of the company and revokes their tokens. The Firestore rules refuse
  every request for a suspended company (`companyActive()` in `sameCompany()`), so
  an open session stops working at once. Reactivating re-enables only the users
  the company had not switched off itself. Limit: `storage.rules` do not check
  the company status, so a file URL held by a signed-in user stops working when
  their token is revoked or expires (at most an hour).
- **Export.** "Export all data" streams every document and nested collection of a
  company to `platformExports/{companyId}/<time>.json` in Cloud Storage
  (timestamps as ISO strings; Auth accounts and stored files are not included)
  and returns a 15 minute signed URL. Signing needs the **Service Account Token
  Creator** role for the functions service account on itself.
- **TTL.** The invoice counter keeps small markers in `companyStats/{id}/events`
  with an `expireAt` field. `firestore.indexes.json` declares the TTL policy for
  that field; deploy it with `firebase deploy --only firestore:indexes`.
- There is no delete in the UI. Suspend instead.

### First platform admin

Run once, with credentials for the Firebase project (Application Default
Credentials or `GOOGLE_APPLICATION_CREDENTIALS`):

```bash
npm run platform-admin -- owner@example.com --name "Product Owner" --project my-project-id
```

It sets the `platformAdmin` claim for that email, creates the account with a
generated password (printed once) if it does not exist, and writes
`platformUsers/{uid}`. It refuses an account that belongs to a company. Use
`--password` to choose the password and `--yes` to skip the project
confirmation. Against the emulators (`FIREBASE_AUTH_EMULATOR_HOST` set) no
confirmation is asked. Further platform admins are created in the console
(Platform users) or with the `createPlatformUser` callable.

### Platform tests

- `npx vitest run`: unit tests, including `src/lib/platform.test.ts`.
- `npm run test:emulator`: rules and callable tests, including
  `tests/rules/platform.rules.test.ts` and `tests/functions/platform.callables.test.ts`
  (only platform admins can call `createCompany` and `setCompanyStatus`, owners
  cannot read the platform data, a suspended company cannot sign in, and the
  wizard result matches the created documents).

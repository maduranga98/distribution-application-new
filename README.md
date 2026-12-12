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

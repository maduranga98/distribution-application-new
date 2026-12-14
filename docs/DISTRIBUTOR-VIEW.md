# Distributor view

What a distributor sees in a principal-mode company, which callables back it, and how data moves.

## Screens

| Screen                 | Route                                                                             | Reads                                                       | Writes                                                                |
| ---------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------- |
| Home                   | `/`                                                                               | one small document or scoped query per card                 | nothing                                                               |
| My business            | `/my-business`                                                                    | own distributor document, bills, payments, customers, users | own contact details only                                              |
| Stock                  | `/stock`                                                                          | `stockBalances` (`dist_`, `ret_`, vehicles)                 | adjustments (limit applies)                                           |
| Loading                | `/loading`                                                                        | `loadings`                                                  | drafts; `postLoading`, `cancelLoading`                                |
| Closings               | `/closings`                                                                       | `dayClosings`                                               | `approveClosing`, `rejectClosing`, `adjustClosing`, `resolveShortage` |
| Cheques                | `/payments/cheques`                                                               | `payments`                                                  | `createChequeDeposit`, `setPaymentStatus`                             |
| Balances, statement    | `/balances`                                                                       | `customers`, `distributorBalances`                          | adjustments                                                           |
| Market returns, claims | `/market-returns`                                                                 | `marketReturns`, `marketClaims`                             | `receiveMarketReturn`, `inspectMarketReturn`, `submitClaim`           |
| Cash book              | `/cashbook`                                                                       | `cashbook`                                                  | `recordBankDeposit`, `closeCashDay`, expenses                         |
| Team, Targets          | `/team`, `/team/targets`                                                          | `users`, `targets`                                          | `targets`                                                             |
| Reports                | `/reports/monthly-sales`, `/reports/rep-performance`, `/reports/sales-by-product` | `dailyStats`, `targets`                                     | none                                                                  |

The home cards, in order: Today, Month to date against target, Stock value and low stock, Loading board, Closings to approve, Cheques due, Overdue bills and broken promises, Returns and claims, Orders by status, Cash today. Each links to its module.

## Data flow

1. Company GRN, distributor receives (`approveGrn`): stock moves to `dist_{id}`.
2. Distributor loads a vehicle (`postLoading`): `dist_{id}` to the vehicle, idempotent per loading.
3. The rep sells (`invoices`) and collects (`payments`): triggers move vehicle stock, customer balances, `dailyStats`.
4. Day closing: the distributor approves (`approveClosing`). Counted stock returns to `dist_{id}`, cash enters the cash book as `handover_in`, a shortage becomes a `repShortages` record.
5. Cheques: deposited with `createChequeDeposit`, a bounce is `setPaymentStatus`.
6. **Market return and claim.** The rep records a `marketReturns` document (status `collected`) and the stock moves to `ret_{distributorId}`. The distributor receives, then inspects (`inspectMarketReturn`, idempotent): resaleable items go back to `dist_{id}`, damaged items are written off or claimed, the shop is credited once. `submitClaim` creates a `marketClaims` document for the company. On approval the company's credit note must be a `balanceAdjustments` entry of type `credit_note` (`partyType: distributor`), added to the distributor ledger by the existing finance path, and the claim records `creditNoteNo` and `approvedValue`. No client can write any credit note or claim credit field. **`decideClaim` is not in this repository yet.**
7. Statistics: `marketReturnValue` is counted once per return; monthly net sales = sales − returns − market returns, all at price.

## Money

Integer LKR cents everywhere; percentages in basis points. Distributor statement PDF: Payments tab (staff) or My business (distributor), `/balances/statement/distributor/{id}`.

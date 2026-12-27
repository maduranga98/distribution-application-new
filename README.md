# Company App

The web dashboard of the Distribution System for Sri Lankan distribution companies. One React app serves the company (owner, manager, store) and the distributor, chosen by the signed-in user's role. The rep field app is a separate PWA.

**Stack:** Vite, React 18, TypeScript (strict), Tailwind CSS, React Router, Firebase (Auth, Firestore, Functions 2nd gen, Storage, Hosting), TanStack Table, React Hook Form with Zod, jsPDF, xlsx.

More documents:

| Document                                         | What it is                                                  |
| ------------------------------------------------ | ----------------------------------------------------------- |
| [docs/SECURITY.md](docs/SECURITY.md)             | Every collection and who may read and write it              |
| [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) | Nightly export, restore, recalculate everything             |
| [CLAUDE.md](CLAUDE.md)                           | The rules the code follows (money, tenancy, data ownership) |

## 1. Setup

You need Node 22 (the functions run on Node 22; the web app needs 20 or newer), Java 17 or newer (the Firestore emulator), and the Firebase CLI (`npm i -g firebase-tools`, or use `npx firebase`).

```bash
npm ci
npm --prefix functions ci
cp .env.example .env.local     # then fill it in, see the next section
```

The Firebase project id is in `.firebaserc` (`distro-tracker-pro`). Change it with `firebase use <project>`.

### Environment variables

**Web app** (`.env.local`, read by Vite at build time). Values are in the Firebase console, Project settings, Your apps.

| Variable                            | Required | Meaning                                                            |
| ----------------------------------- | -------- | ------------------------------------------------------------------ |
| `VITE_FIREBASE_API_KEY`             | yes      | Web API key (not a secret)                                         |
| `VITE_FIREBASE_AUTH_DOMAIN`         | yes      | `<project>.firebaseapp.com`                                        |
| `VITE_FIREBASE_PROJECT_ID`          | yes      | Project id                                                         |
| `VITE_FIREBASE_STORAGE_BUCKET`      | yes      | Default storage bucket                                             |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | yes      | Sender id                                                          |
| `VITE_FIREBASE_APP_ID`              | yes      | Web app id                                                         |
| `VITE_FIREBASE_FUNCTIONS_REGION`    | no       | Functions region, default `us-central1`                            |
| `VITE_USE_EMULATORS`                | no       | `true` talks to the local emulators                                |
| `VITE_DEMO_SESSION`                 | no       | Development only: skip sign-in. **Never set in a deployed build.** |
| `VITE_REP_APP_URL`                  | no       | Where the rep PWA is hosted; reps who sign in here are sent there  |

A missing required variable shows a clear start-up screen instead of a blank page.

**Cloud Functions** read plain parameters from `functions/.env.<project-id>`. Secret Manager is not used for now, so no extra Google API has to be enabled to deploy. The file stays on your machine (it is git-ignored) and is uploaded with the deploy; none of it is ever sent to the browser. Move the two SMS values to Secret Manager later if you want (swap `defineString` for `defineSecret` in `functions/src/sms/config.ts`).

| Name                  | Kind      | Where it is set                         | Meaning                                                                                           |
| --------------------- | --------- | --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `DIALOG_SMS_API_KEY`  | parameter | `functions/.env.<project-id>`           | API key of the SMS gateway                                                                        |
| `DIALOG_DLR_TOKEN`    | parameter | `functions/.env.<project-id>`           | Shared token that proves a delivery receipt came from the gateway                                 |
| `DIALOG_SMS_ENDPOINT` | parameter | `functions/.env.<project-id>`           | Gateway URL                                                                                       |
| `BACKUP_BUCKET`       | parameter | `functions/.env.<project-id>`           | Bucket for nightly exports, default `<project>-firestore-backups`                                 |
| `SMS_PROVIDER`        | parameter | `functions/.env.demo-distribution` only | `fake` records messages instead of sending. **Works only in the emulator**; ignored when deployed |

**Scripts** (the command line tools read the environment):

| Variable                                                                     | Used by                   | Meaning                       |
| ---------------------------------------------------------------------------- | ------------------------- | ----------------------------- |
| `GCLOUD_PROJECT`                                                             | `recalc:all`, `seed:demo` | Target project for a real run |
| `GOOGLE_APPLICATION_CREDENTIALS`, or `gcloud auth application-default login` | same                      | Credentials for a real run    |
| `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`                     | scripts with `--emulator` | Set for you with `--emulator` |

## 2. Emulator workflow

```bash
npm run emulators          # builds the functions, then starts Auth, Firestore, Functions, Storage, Hosting and the UI (http://127.0.0.1:4000)
```

In a second terminal, with `VITE_USE_EMULATORS=true` in `.env.local`:

```bash
npm run seed:platform                          # a platform admin and a small test company
npm run seed:platform -- --mode direct         # the same in direct mode
npm run seed:demo -- --emulator                # the full demo company (see section 5)
npm run dev                                    # the app on http://localhost:5173
```

`seed:platform` prints the platform admin and owner logins. Set `SMS_PROVIDER=fake` is already done for project `demo-distribution`; if you start the emulators for another project id, add `functions/.env.<that id>` with `SMS_PROVIDER=fake`, or messages go to the real gateway endpoint (which is empty locally, so they fail and are logged).

Run scripts against a manually started emulator with the demo project id, or sign-in fails:

```bash
GCLOUD_PROJECT=demo-distribution npm run seed:platform
```

### Tests

| Command                         | What it runs                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `npm test`                      | Unit tests of the web app and the index check (`tests/indexes`), about 800 tests, no emulator                                  |
| `npm --prefix functions test`   | Unit tests of the functions                                                                                                    |
| `npm run test:emulator`         | Starts the emulators and runs the security rules tests (including the full role matrix) and the Cloud Functions emulator tests |
| `npm run e2e`                   | Starts the emulators and runs the Playwright scenarios in `e2e/` (below)                                                       |
| `npm run lint`, `npm run build` | Lint, type check and production build                                                                                          |
| `npm run check:bundle`          | Fails when the first screen is over 400 KB gzipped (after `npm run build`)                                                     |

**End-to-end scenarios** (`e2e/principal.spec.ts`, `e2e/direct.spec.ts`) drive the real app in Chromium against the real functions and rules:

- Principal mode: the platform admin creates a company; the owner finishes the setup checklist and imports distributors, products and opening stock; creates a distributor, a rep and a store login; the distributor imports customers; the owner raises and sends a GRN; the distributor receives it 5 short and the shortage returns to the store; the distributor places an order; the company accepts, sends to store, the store confirms it set, the company bills it (10 percent trade discount, 18 percent VAT, due in 30 days: Rs. 2,124.00), dispatches it; exactly one SMS reaches the fake provider; the distributor's payment settles the bill. Stock and balances are read from Firestore and checked after every step.
- My business: a distributor opens its own profile at `/my-business` (the same tabs staff see at `/distributors/:id`, from one registry in `src/features/distributors/profileTabs.tsx`), edits its contact details, and sees the terms the company set read-only.
- Direct mode: a company in direct mode hides Orders, Bills and Distributors; a self GRN is approved on the spot and lands in the company's own stock.

Playwright needs Chromium. Where it is not installed: `npx playwright install chromium`. To run one file against emulators you started yourself: `GCLOUD_PROJECT=demo-distribution npx playwright test e2e/direct.spec.ts`.

**Performance budget.** Every page is a lazy chunk and Firebase and React are separate vendor chunks. The first screen (entry plus what it loads before sign-in) is about 257 KB gzipped, budget 400 KB. `npm run check:bundle` enforces it. Every Firestore query used by the app has its composite index in `firestore.indexes.json`; `tests/indexes/indexes.test.ts` lists the queries and fails when one has none.

## 3. Deploy

First time on a project (once):

1. Upgrade the project to the **Blaze** plan (functions and scheduled functions need it).
2. Console, Build: turn on **Authentication** with the **Email/Password** provider, create the **Firestore** database (production mode, region near Sri Lanka, for example `asia-south1`) and **Storage**.
3. Set the SMS values (skip if SMS is not used yet; the functions then record messages as failed and say so in the SMS log): put `DIALOG_SMS_ENDPOINT`, `DIALOG_SMS_API_KEY` and `DIALOG_DLR_TOKEN` in `functions/.env.<project-id>` (copy `functions/.env.example`). Never commit that file.
4. Set up backups: [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md), "One-time setup".
5. Create the platform admin (below).

Every release:

```bash
npm ci && npm --prefix functions ci
npm run lint && npm test && npm run test:emulator    # all must pass
npm run build && npm run check:bundle                # web app, then the size budget
firebase deploy --only firestore:rules,firestore:indexes   # rules and indexes first
firebase deploy --only functions                           # builds the functions first (predeploy)
firebase deploy --only hosting                             # serves ./dist
```

`npm run deploy` does build and everything in one go. Index builds take a few minutes on a big database; deploy indexes before the app that needs them. After deploying for the first time to a project that already has data, run `rebuildStatsTotals` once (owner) or `npm run recalc:all`.

**Rollback.** Hosting: Console, Hosting, Release history, Rollback. Functions: redeploy the previous commit. Rules: redeploy the previous `firestore.rules`.

### The platform admin

The platform admin is a Firebase Auth user with the custom claim `platformAdmin: true` and no company. Make one (once per project) with the Admin SDK and application default credentials:

```bash
gcloud auth application-default login
GCLOUD_PROJECT=<project-id> node -e "
const admin = require('./functions/node_modules/firebase-admin');
admin.initializeApp();
(async () => {
  const user = await admin.auth().createUser({ email: 'you@yourcompany.example', password: process.argv[1], displayName: 'Platform admin' });
  await admin.auth().setCustomUserClaims(user.uid, { platformAdmin: true });
  console.log('created', user.uid);
})();
" 'choose-a-long-password'
```

The platform admin signs in to the same web app and lands on the platform page (demo reset only). Creating a company is a callable, see the checklist.

## Rep app

The sales rep's phone app is an installable web app in `rep/`, on the same Firebase project, rules and functions as this dashboard. Its data code is in `src/data/rep`, its pure logic in `src/lib/rep*.ts`.

```bash
npm run dev:rep            # http://localhost:5174 (uses the same .env.local)
npm run build:rep          # builds into dist-rep/
```

**First deployment**

1. Create its hosting site once: `firebase hosting:sites:create distro-tracker-pro-rep`. If that id is taken, choose another and put it in `firebase.rep.json`.
2. Deploy rules and indexes first: `firebase deploy --only firestore:rules,firestore:indexes`.
3. `npm run deploy:rep`.
4. Set `VITE_REP_APP_URL` to the site's address and redeploy the dashboard, so a rep who signs in there is pointed to the app.

The GitHub workflows deploy the dashboard only; the rep app is released with `npm run deploy:rep`.

**Signing in.** A rep uses the rep code and password made under Team. A new phone also needs the company ID once: open `https://<rep site>/login?c=<companyId>` or type it in.

**Offline.** The phone must be online to sign in the first time and to reserve bill numbers (300 at a time, topped up automatically). Bills, payments, returns, attendance and the day closing are saved on the phone and sent when the signal returns; the home screen shows what is still waiting. Stock and balances are still written only by Cloud Functions.

**Pricing.** A shop bill charges the listed price of the shop's price list. No VAT line is added.

**Printing.** Receipts are 80 mm PDFs, shared or printed through the phone. Bluetooth thermal printers are not driven directly.

## 4. Operating it

- **Logs.** Every callable and trigger writes one structured JSON line: `{ fn, kind, companyId, uid, role, durationMs, outcome, ids }`. In Cloud Logging filter on `jsonPayload.fn="advanceOrder"` or `jsonPayload.companyId="..."`. `outcome` is `ok`, `refused` (the user did something not allowed) or `error` (a fault; the user sees a generic message).
- **Errors in the browser.** A global error boundary shows a "Something went wrong" screen with Reload and Home, a router error screen for broken routes, and `window` error handlers report to the console in one format (`src/lib/errorReport.ts`). Plug a service such as Sentry in at `reportError` when wanted.
- **Money and stock drifting.** Derived values (customer and distributor balances, stock balances, totals) are written only by functions and can be rebuilt from facts at any time: `npm run recalc:all -- --company <id>`. See [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md). A nightly job (`nightlyBalanceCheck`) reports balance drift to the notifications bell.
- **Retries.** Callables are safe to retry (see the table in [docs/SECURITY.md](docs/SECURITY.md)); every trigger writes a processed marker, so a duplicate event changes nothing.

## 5. Demo data

`npm run seed:demo -- --emulator` (or against a project with `GCLOUD_PROJECT=<id> npm run seed:demo -- --project <id>`) creates **Lanka Foods (Demo)**: 3 distributors (Kandy, Galle, Jaffna), 60 products in 6 categories, 300 customers (about 30 percent with an opening balance), and a month of orders from five weeks ago to today with their bills (10, 8 and 5 percent trade discount, 18 percent VAT), GRNs, stock movements and payments: some paid in full, some part paid, some overdue. Three orders placed today wait for the company to accept them. The same seed always gives the same data.

It prints the logins. All of them share one password, shown once:

| Login                                                              | Role                   |
| ------------------------------------------------------------------ | ---------------------- |
| `owner@demo.example`, `manager@demo.example`, `store@demo.example` | owner, manager, store  |
| `kandy@demo.example`, `galle@demo.example`, `jaffna@demo.example`  | the three distributors |

**Reset button.** Sign in as the platform admin, open **Platform, Demo data** (`/platform/demo`) and press **Reset demo data**. It asks for confirmation, deletes every company flagged `isDemo` and its logins, and seeds a new one, then shows the new owner password. Only a platform admin can call it (`resetDemoCompany`); no real company can be touched because only the `isDemo` flag selects what is deleted and clients cannot set it. Two resets at once are refused. The reset takes up to a couple of minutes.

## 6. Onboarding a real company

Do these in order. Tick each one with the customer.

**A. Before the first day**

- [ ] Agree the company name, a short invoice prefix (2 to 4 capitals), the plan, and the owner's name and email.
- [ ] Decide the mode: `principal` (a company with distributors) or `direct` (one distributor, no orders or company bills).
- [ ] **Register the SMS sender ID** (next section). It takes days, so start first.
- [ ] Collect: distributor list (code, name, owner, phone, SMS number, credit limit, trade discount, payment terms), product list (code, name, category, cost, company price, distributor price, MRP, VAT yes or no), opening stock per store, customer list per distributor.

**B. Create the company (platform admin)**

Sign in as the platform admin and open **Platform, Create company** (`/platform/companies/new`). Fill in the company, the setup (mode, invoice prefix, plan) and the owner.

The result shows the company and a one-time temporary password for the owner. Hand the password over in person or by a private channel. The owner changes it at first sign-in.

- [ ] Company created, `companyId` written down.
- [ ] Owner signed in once and changed the password.

**C. Set up (the owner, using the dashboard checklist)**

- [ ] Settings, Company: legal name, address, phone, logo. VAT stays 18 percent.
- [ ] Settings, Sales and Stock: payment terms, credit limit mode, low stock threshold. Numbering: prefixes for orders, bills and GRNs.
- [ ] Stores: rename "Main store" or add more.

**D. Import the data** (each page has a template to download, a preview with every error shown, and nothing is saved until the owner confirms)

- [ ] Distributors, then Products, then Opening stock (a store and product can be opened only once; later fixes are adjustments).
- [ ] Customers: signed in as the distributor, Customers, Import. Check the count and a few balances after.

**E. Create the users** (Team, New user; a temporary password is shown once)

- [ ] One **distributor** login per distributor.
- [ ] **Store** users and **managers**.
- [ ] **Reps**: code of 3 or 4 capitals or digits (unique; appears in invoice numbers), phone, distributor, daily cash limit, routes. A rep signs in with the code.
- [ ] Every user signed in once and changed the temporary password.

**F. Switch on messages**

- [ ] Sender ID registered and set (below).
- [ ] Settings, Messaging: turn on SMS, check the template preview, send a test message to the owner's phone.
- [ ] Each distributor has an SMS number.

**G. Go-live check** (do it with real data, then cancel the test documents)

- [ ] One GRN sent and received; stock moved.
- [ ] One order placed, accepted, set, billed, dispatched; the SMS arrived; the distributor balance is right.
- [ ] One payment recorded; the bill shows paid.
- [ ] Backups: the first night's folder exists in the backup bucket ([docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md)).
- [ ] The owner knows who to call.

### Registering the SMS sender ID

The sender ID is the name the customer's distributors see on the message (for example `LANKAFOODS`). It is registered with the SMS provider and the mobile operators, not by this app.

1. Choose a name of up to 11 letters or digits, no spaces, that is the company's own name or brand.
2. Ask the SMS provider (the gateway behind `DIALOG_SMS_ENDPOINT`) to register it for the company, with the company's registration documents if they ask. Allow several working days; ask the provider for their current rules.
3. When the provider confirms, record it on the company: Firebase console, Firestore, `companies/{companyId}`, field `settings.smsSenderId`. The owner **cannot** change it from the app (the rules refuse it), so a customer cannot send under a name that was not registered.
4. Settings, Messaging shows the sender ID. Send the test message.
5. If the gateway has a delivery-receipt option, give it the URL of the `smsDeliveryReceipt` function and the `DIALOG_DLR_TOKEN` value, so the SMS log shows Delivered.

Until the sender ID is set, the SMS log shows messages as failed with the reason; nothing else in the system waits on SMS.

## Reference

### Order workflow (principal mode)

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

#### Owner email for new orders (Trigger Email extension)

1. Install the **Trigger Email from Firestore** extension (`firebase/firestore-send-email`).
2. Set the **Email documents collection** to `mail`. Set the SMTP connection URI and the default FROM address.
3. In the dashboard, open Settings → Messaging and turn on **Email the owner about new orders** (`settings.orderEmailEnabled`).

When a distributor places an order, the function writes `mail/order_{companyId}_{orderId}` addressed to each active user with the `owner` role. The `mail` collection is closed to clients. With the setting off, or the extension not installed, orders still work and only the in-app bell is used.

#### Tests

```bash
npx vitest run                                   # unit tests
firebase emulators:exec --only firestore --project demo-distribution \
  "cd functions && npx vitest run -c vitest.emulator.config.mts src/orders"
```

### Overview, reports and daily stats

The overview and every report read **precomputed** data only: one `dailyStats` document per day and scope, `statsTotals`, counts, and small indexed queries. Nothing scans a collection in the browser.

- `companies/{c}/dailyStats/{date}_{scope}` where scope is `company`, `d_{distributorId}` or `r_{repId}`. Cloud Functions keep flat counters (sales, returns, collections, bills, cash, credit, attendance, SMS) and per-distributor, product, rep, route and stock-movement maps with `FieldValue.increment`. Each source event writes a marker in `statsProcessed/{key}` in the same transaction, so a retried trigger never counts twice. Cancelling an invoice or bouncing a payment reverses its delta once.
- `companies/{c}/statsTotals/{company|d_{id}}` holds what shops and distributors owe, maintained from balance changes. **Call `rebuildStatsTotals` once (owner only) after deploying**, to include balances that existed before.
- There is no backfill of `dailyStats` for history before deployment.
- Invoices are read as `type` (`sale`, `return`, `distributor_sale`), `distributorId`, `repId` or `createdBy`, `routeId`, `total`, `paymentType`, `paidAmount`, `issueDate` or `date`, and `lines[{productId, qty, lineTotal}]`. Attendance is `{repId, distributorId, date, createdAt}`. Payments use `repId`, `method`, `status`.
- **Daily email**: turn on Settings → Messaging → Daily summary email. `dailySummaryEmail` runs at 06:30 Colombo time and writes `mail/summary_{companyId}_{date}` for the Firebase Trigger Email extension to send to the owner.
- **Reports** live in `src/features/reports/reports`. A report is a query, its columns and its own filters passed to `ReportPage`, which adds the date range, saved filters (kept in `localStorage`), the cached last result, skeletons, totals, and CSV and PDF export. Register new ones in `registry.ts`. Each is a separate chunk.
- **Monthly sales and Rep performance** read `dailyStats` only (`marketReturnValue`, `shopVisits` counters are added by `onMarketReturnCreatedStats` and the invoice trigger). Back-fill market returns for old days with `npm run rebuild:market-returns -- --company <id> [--emulator]`.
- **Targets**: `companies/{c}/targets/{repId}_{YYYY-MM}`, set by the distributor in Team → Targets.
- Deploy `firestore.indexes.json` (new composite indexes) with the rules.
- Distributor screens, callables and data flow: see `docs/DISTRIBUTOR-VIEW.md`.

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

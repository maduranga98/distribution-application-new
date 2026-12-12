Project: Company App, the web dashboard of the Distribution System for Sri Lankan distribution companies. One React app for both the company view and, later, the distributor view, chosen by the user's role. Rep field app is a separate PWA built after this.

Stack: Vite, React 18, TypeScript (strict), Tailwind CSS, React Router, Firebase JS SDK v10 modular (Auth, Firestore, Functions, Storage, Hosting), Cloud Functions 2nd gen in TypeScript, xlsx (SheetJS) for imports, TanStack Table for data grids, React Hook Form with Zod for forms, jsPDF for PDFs. No other UI libraries.

UI: minimalist and modern, desktop first but usable at tablet width, left sidebar navigation, one accent colour, generous spacing, no decoration. Light theme. English UI; all text through a t() helper so Sinhala can be added later. Every list has search, sort, empty state and loading state.

Money: integer LKR cents everywhere, one formatting helper, no floats. VAT is a fixed 18 percent kept in company settings (vatRate, default 18). Percentages stored as basis points or integers, never floats.

Tenancy: one Firebase project. All data under companies/{companyId}/... Documents scoped to a distributor carry distributorId. Roles: owner, manager, store, distributor, rep. Claims { companyId, role, distributorId, vehicleId } come from Firebase Auth custom claims and are the only source of identity; never trust ids sent from the client.

Company modes: settings.mode is 'principal' (a company with distributors) or 'direct' (a single distributor: distributorId is 'self', and orders, company bills and dispatch are hidden; the distributor creates self-GRNs that are auto-approved).

Data rules: clients write only master data and append-only facts; derived values (customers.balance, stockBalances, dailyStats, distributor balances) are written only by Cloud Functions. Order and GRN status changes go only through callable functions (advanceOrder, approveGrn). Human-readable numbers (ORD-000123, DB-000045, GRN-000012) come from a counter function; document IDs are random except where a prompt says otherwise.

Code quality: full production-ready files, no pseudocode or TODOs, no any, small components, data access in hooks under src/data, pure logic in src/lib with Vitest tests, Cloud Functions with emulator tests, security rules with emulator tests. Handle loading, empty and error states. Every destructive action asks for confirmation; nothing is hard-deleted if it has history (use active=false).

Folders: src/app (routes, layout), src/features/<module>, src/data, src/lib, src/ui, functions/src.


Read CLAUDE.md. Do not rebuild anything: refactor and extend src/features/distributors.

1. Extract the body of DistributorDetailPage into src/features/distributors/DistributorProfile.tsx with props { distributorId: string; audience: 'staff' | 'self' }. DistributorDetailPage becomes a thin wrapper (route param id, audience 'staff', the existing back link and staff-only actions: edit, deactivate, reactivate, create login). Behaviour for owner and manager must not change; the existing distributors tests must still pass unchanged.
2. Add src/features/distributors/profileTabs.tsx: a registry array of { value, labelKey, audiences, modes, action (a PERMISSIONS action or null), Component: ({ distributorId }) => JSX }. Register the current tabs through it: overview, orders, bills, payments, customers (audience staff only when settings.companySeesShopData is true; always for self), users. Later prompts add one registry line each (stock, loadings, closings, credit, returns, cashbook). The Tabs component and the ?tab= search param keep working as today.
3. New route /my-business (lazy, inside the dashboard layout, RequireRole ['distributor']) rendering <DistributorProfile distributorId={session.distributorId} audience='self' />. Add one NAV_GROUPS item 'My business' (nav.myBusiness in en.ts) under Master data, roles ['distributor'], modes ['principal']. In direct mode the profile is the company settings page, so the item is hidden.
4. audience 'self' differences, all in the registry and props, not in copies of components:
   - Header: name, code, area; no active badge actions, no deactivate, reactivate or edit-all.
   - Overview tab: the same cards (balance owed to the company, credit limit and what is left, last order, last bill, terms) plus a read-only 'Your terms' card with trade discount percent, payment terms days and the VAT number; a note that these are set by the company.
   - An 'Edit contact details' action opening DistributorFormModal in a limited mode that shows only phone, SMS number, email, address and notes (the rest is hidden, not just disabled). The SMS number keeps its 07XXXXXXXX validation.
   - Users tab: lists the distributor's logins, with no 'create login' (reps are made in Team; distributor logins are made by the company).
5. firestore.rules, distributors update: add a second allow update for a distributor on its own document (request.auth.token.distributorId == id, role distributor) that may change only phone, smsNumber, email, address, notes and updatedAt (hasOnly on the changed keys) and nothing else, never balance, creditLimit, tradeDiscountPercent, paymentTermsDays, code, active, isSelf. Reuse the existing changesAny helper style. Add the action distributor.updateContact to PERMISSIONS for the distributor role and the comment on the rule. Write the contact update through the existing distributorsWrite.ts helpers with a new function updateOwnContact (audit log entry with the distributor's own distributorId, which rules already allow).
6. Tests: a unit test for the registry filter by audience, mode and permission; a component test that audience 'self' hides the staff actions and the restricted fields; rules tests for the new update (allowed: phone; denied: creditLimit, balance, another distributor's document, a manager-only field); update tests/rules/security-matrix.rules.test.ts; extend e2e/principal.spec.ts so a distributor opens My business, edits the phone, and sees the company's terms read-only.

Output every changed file in full, and list the files you did not touch.

Project: Company App, the web dashboard of the Distribution System for Sri Lankan distribution companies. One React app for both the company view and, later, the distributor view, chosen by the user's role. Rep field app is a separate PWA built after this.

Stack: Vite, React 18, TypeScript (strict), Tailwind CSS, React Router, Firebase JS SDK v10 modular (Auth, Firestore, Functions, Storage, Hosting), Cloud Functions 2nd gen in TypeScript, xlsx (SheetJS) for imports, TanStack Table for data grids, React Hook Form with Zod for forms, jsPDF for PDFs. No other UI libraries.

UI: minimalist and modern, desktop first but usable at tablet width, left sidebar navigation, one accent colour, generous spacing, no decoration. Light theme. English UI; all text through a t() helper so Sinhala can be added later. Every list has search, sort, empty state and loading state.

Money: integer LKR cents everywhere, one formatting helper, no floats. VAT is a fixed 18 percent kept in company settings (vatRate, default 18). Percentages stored as basis points or integers, never floats.

Tenancy: one Firebase project. All data under companies/{companyId}/... Documents scoped to a distributor carry distributorId. Roles: owner, manager, store, distributor, rep. Claims { companyId, role, distributorId, vehicleId } come from Firebase Auth custom claims and are the only source of identity; never trust ids sent from the client.

Company modes: settings.mode is 'principal' (a company with distributors) or 'direct' (a single distributor: distributorId is 'self', and orders, company bills and dispatch are hidden; the distributor creates self-GRNs that are auto-approved).

Data rules: clients write only master data and append-only facts; derived values (customers.balance, stockBalances, dailyStats, distributor balances) are written only by Cloud Functions. Order and GRN status changes go only through callable functions (advanceOrder, approveGrn). Human-readable numbers (ORD-000123, DB-000045, GRN-000012) come from a counter function; document IDs are random except where a prompt says otherwise.

Code quality: full production-ready files, no pseudocode or TODOs, no any, small components, data access in hooks under src/data, pure logic in src/lib with Vitest tests, Cloud Functions with emulator tests, security rules with emulator tests. Handle loading, empty and error states. Every destructive action asks for confirmation; nothing is hard-deleted if it has history (use active=false).

Folders: src/app (routes, layout), src/features/<module>, src/data, src/lib, src/ui, functions/src.

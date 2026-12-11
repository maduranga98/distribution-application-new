Project: Rep App, a mobile-first offline PWA for field sales reps of Sri Lankan distribution companies. Part of the Distribution System (see the Body-First Spec).

Stack: Vite, React 18, TypeScript (strict), Tailwind CSS, React Router, Firebase JS SDK v10 modular (Auth, Firestore, Functions), vite-plugin-pwa (Workbox). No other UI or state libraries unless a prompt says so; use React context plus small hooks.

UI: minimalist and modern, mobile first (360 px wide), large touch targets (min 44 px), one primary action per screen, neutral palette with one accent colour, no decoration. Light theme only for now. English UI; all text goes through a t() helper so Sinhala can be added later.

Money: integer LKR cents everywhere. Format only at the edge with one helper. Never use floats for money.

Tenancy: all data lives under companies/{companyId}/... The user's companyId, role, distributorId and vehicleId come from Firebase Auth custom claims. Never take them from user input.

Offline rules:

1. Firestore persistence is on (persistentLocalCache with multi-tab manager). Never block the UI waiting for a server write; call the write and move on. Await only reads from cache.
2. Show a Pending or Synced badge per document using metadata.hasPendingWrites.
3. The client only writes append-only facts: invoices, payments, attendance, stock movements of type damage, day closings. Balances, stock balances and daily stats are derived by Cloud Functions; the client only reads them and never edits them.
4. Invoice number format INV-{repCode}-{000123}; the document ID equals the invoice number, so a retried write cannot create a duplicate. Numbers come from a block of 300 reserved through the reserveInvoiceBlock callable and stored locally.
5. Every write carries deviceId, createdAtClient (ISO string) and repId.

Code quality: full production-ready files, no pseudocode or TODOs, no any, small components, hooks for data access in src/data, pure functions for money and totals in src/lib with unit tests (Vitest). Handle loading, empty and error states.

Folders: src/app (routes, layout), src/features/<module>, src/data (Firestore hooks), src/lib (money, totals, ids, print), src/ui (shared components), src/firebase.ts.

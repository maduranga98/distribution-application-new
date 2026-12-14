# Backup and restore

Three layers protect the data:

1. **Nightly export** of all of Firestore to a Cloud Storage bucket (the function `nightlyFirestoreExport`, 01:00 Colombo time, one folder per night).
2. **Point-in-time recovery** (recommended, switch it on once): any moment in the last 7 days.
3. **Recalculate everything**: derived values (stock, balances, totals) can always be rebuilt from the facts, so a restore never has to be perfect about them.

The nightly export covers the whole database, so every distributor collection is inside it with no extra setup: `loadings`, `dayClosings`, `cashbook`, `cashHandovers`, `chequeDeposits`, `expenses`, `marketReturns`, `marketClaims`, `repShortages`, `stocktakes`, `followUps` and `targets`. After a restore, rebuild derived values (see below); market return statistics for old days can be re-applied with `npm run rebuild:market-returns -- --company <id>`.

Firebase Auth users are not part of a Firestore export. Export them separately (below).

## One-time setup per project

Replace `PROJECT` with the Firebase project id and `REGION` with the bucket region (use the same region as the Firestore database, for example `asia-south1`).

```bash
gcloud config set project PROJECT
gcloud storage buckets create gs://PROJECT-firestore-backups --location=REGION --uniform-bucket-level-access
```

Keep 35 days of exports, then delete older ones:

```bash
cat > lifecycle.json <<'JSON'
{ "rule": [{ "action": { "type": "Delete" }, "condition": { "age": 35 } }] }
JSON
gcloud storage buckets update gs://PROJECT-firestore-backups --lifecycle-file=lifecycle.json
```

The scheduled function runs as the default compute service account of the project. Let it start exports and write to the bucket:

```bash
SA="$(gcloud projects describe PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud projects add-iam-policy-binding PROJECT --member="serviceAccount:$SA" --role="roles/datastore.importExportAdmin"
gcloud storage buckets add-iam-policy-binding gs://PROJECT-firestore-backups --member="serviceAccount:$SA" --role="roles/storage.admin"
```

A bucket named differently from `PROJECT-firestore-backups` is set with the function parameter `BACKUP_BUCKET` (in `functions/.env.PROJECT`, one line: `BACKUP_BUCKET=my-bucket`).

Switch on point-in-time recovery (keeps a rolling 7 days; small extra storage cost):

```bash
gcloud firestore databases update --database='(default)' --enable-pitr
```

Deploy the function with the rest: `firebase deploy --only functions`. Cloud Scheduler and Pub/Sub must be enabled on the project (the Blaze plan is required for functions anyway).

### No function? Use a gcloud schedule instead

The function is the default. If you prefer a scheduler job that calls the Firestore API directly, create it once instead (do not run both):

```bash
gcloud scheduler jobs create http firestore-nightly-export \
  --schedule="0 1 * * *" --time-zone="Asia/Colombo" --location=REGION \
  --uri="https://firestore.googleapis.com/v1/projects/PROJECT/databases/(default):exportDocuments" \
  --http-method=POST --headers="Content-Type: application/json" \
  --message-body='{"outputUriPrefix":"gs://PROJECT-firestore-backups/scheduled"}' \
  --oauth-service-account-email="$SA"
```

Firestore puts every export in its own timestamped subfolder under `scheduled/`, so no night overwrites another.

## Take a backup now

```bash
gcloud firestore export gs://PROJECT-firestore-backups/manual-$(date +%Y%m%d-%H%M)
gcloud firestore operations list --filter="done=false"
```

Auth accounts and claims (password hashes included, so treat the file as secret):

```bash
firebase auth:export auth-$(date +%Y%m%d).json --format=json --project PROJECT
```

Store that file somewhere private and delete it when no longer needed.

## Check that backups exist

```bash
gcloud storage ls gs://PROJECT-firestore-backups/
gcloud storage ls gs://PROJECT-firestore-backups/2026-12-12/
```

A good export folder holds a `*.overall_export_metadata` file and an `all_namespaces` folder. Look at the folder list once a week during the pilot. A missing night shows in the function logs (`nightlyFirestoreExport`, severity ERROR).

## Restore

A restore overwrites documents with the same id and **does not delete** documents created after the backup. Decide which case you are in.

### A. Someone changed or deleted a few things, within the last 7 days

Use point-in-time recovery. Export the database as it was just before the mistake, import that into a scratch project, and copy back only what you need:

```bash
gcloud firestore export gs://PROJECT-firestore-backups/pitr-$(date +%Y%m%d-%H%M) \
  --snapshot-time='2026-12-12T08:15:00Z'
```

The snapshot time is UTC, must be a whole minute and no more than 7 days old. Import it into a scratch project (step 3 of case B), read the documents you need there, then write them to the live database with a short Admin SDK script, or by hand in the console for one document.

### B. The data is badly damaged, or older than 7 days

1. **Stop the writers.** Put up a notice, then in the Firebase console turn off the functions that write (or pause the app). Ask users to stay signed out.
2. **Back up the damaged state first**, so the restore itself can be undone:
   ```bash
   gcloud firestore export gs://PROJECT-firestore-backups/before-restore-$(date +%Y%m%d-%H%M)
   ```
3. **Rehearse in a scratch project.** Import into a separate project and look at it. Doing this once per quarter proves the backups work.
4. **Choose the export** (the newest good night) and import it:
   ```bash
   gcloud firestore import gs://PROJECT-firestore-backups/2026-12-11/2026-12-11T19-30-00_12345
   ```
   The path is the folder that holds the `*.overall_export_metadata` file. To restore only some companies' collections, add `--collection-ids=customers,invoices,...`.
5. **Delete what should not exist.** If damage was caused by documents added after the backup, remove them by hand or import into an empty database (`gcloud firestore databases create --database=restored ...`, then import there and switch the app to it).
6. **Restore Auth if accounts were lost:** `firebase auth:import auth-YYYYMMDD.json --hash-algo=SCRYPT ...` (the hash parameters are in the export header; see `firebase auth:import --help`). Claims are kept in the export. Users created after the export must be created again from the Team page.
7. **Recalculate everything.** Derived values are rebuilt from the restored facts (this never changes a fact):
   ```bash
   export GCLOUD_PROJECT=PROJECT
   gcloud auth application-default login
   npm run recalc:all -- --all-companies
   ```
   The script prints every stock balance and party balance it corrected. Rebuild totals only for one company: `npm run recalc:all -- --company COMPANY_ID --only totals`.
8. **Check** a few numbers by eye: a distributor balance against its bills minus payments, stock on hand for one product against its movements, the overview totals.
9. **Turn the writers back on** and tell users.

## Recalculate everything

`npm run recalc:all` rebuilds, for one company or all of them:

| Scope      | Rebuilt from                                    | Result                                 |
| ---------- | ----------------------------------------------- | -------------------------------------- |
| `stock`    | `stockMovements` that were applied              | every `stockBalances` document         |
| `balances` | invoices, payments, allocations and adjustments | every customer and distributor balance |
| `totals`   | the balances above                              | `statsTotals`                          |

```bash
npm run recalc:all -- --company COMPANY_ID                # all three, one company
npm run recalc:all -- --all-companies                     # every company
npm run recalc:all -- --company COMPANY_ID --only stock   # only stock
npm run recalc:all -- --emulator --all-companies          # against the local emulators
```

It is safe to run at any time, and twice in a row changes nothing. It never edits an invoice, payment or movement. A stock movement the system refused for lack of stock appears in `stockErrors` and is not counted until someone reviews it.

`dailyStats` (the overview charts) are counters kept by triggers. They are not rebuilt by this script; they come back as the data is written. After a restore of old data the charts show the restored history.

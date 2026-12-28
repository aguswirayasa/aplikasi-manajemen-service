# Agus Phone Service Ponsel migration operations runbook

Status: local rehearsal procedure ready; production host, data owner, deployment operator, and cutover approval remain required.

## Required operator inputs

Do not start a production rehearsal until all of these are recorded:

- authoritative legacy database path and a recent consistent backup;
- legacy host timezone and approved money/date conversion policy;
- reviewed resolutions for every inspection anomaly and ambiguous cash link;
- target host/OS, persistent local data volume, TLS endpoint, backup directory and retention;
- data owner, deployment operator, approval authority, maintenance window and rollback point.

Never use the operational legacy file as a conversion target. Every rehearsal and cutover writes to new paths.

## Preflight

Run from the application root:

    node --version
    npm --version
    npm ci
    npx prisma validate
    npm run typecheck
    npm run lint
    npm test
    npm run build
    npm run test:e2e

Expected application contract: Node 24.11.x, Next.js 16.3.4, React 19.2.8, Prisma 7.10.0, and next-auth 4.24.15 from the locked package files. Resolve every test/build error before touching release data. The E2E harness is a disposable local production-mode check, not evidence about the final host.

## Rehearsal

1. Stop or freeze legacy writes long enough to take a consistent SQLite online backup.
2. Record the source identity, SHA-256, timestamp, size, and responsible operator.
3. Inspect the sealed source without printing customer rows or credentials:

       npm run db:inspect -- --source <absolute-sealed-source>

4. Review every anomaly with the data owner. Save an explicit policy file; never guess record associations.
5. Convert only to a new target:

       npm run db:convert -- --source <absolute-sealed-source> --target <absolute-new-target> --policy <absolute-approved-policy>

6. Reconcile source and target:

       npm run db:reconcile -- --source <absolute-sealed-source> --target <absolute-new-target> --policy <absolute-approved-policy>

7. Start the production build with DATABASE_URL pointing to the new target and complete authenticated F01–F14 checks.
8. Restart the process and confirm the same database records remain available.
9. Run host-level ten-client read/write contention, last-item and last-wallet races, simultaneous payments/completion, and response-loss replay; record p95 plus invariant checks. The local E2E suite covers these scenarios on the development Windows/SQLite environment, but it does not replace the actual deployment-host gate.

## Online backup and restore

Use new paths on the same deployment OS:

    npm run db:restore-check -- --source <absolute-live-target> --backup <absolute-new-backup> --target <absolute-new-restore>

If --source is omitted, DATABASE_URL is used. The command refuses identical paths and existing destinations, uses SQLite online backup for committed WAL state, and requires integrity, foreign-key, schema, and row-count agreement. Record elapsed time and checksums. Then start the production build against the restored path and prove authenticated reads.

The release target is RPO at most one hour and RTO at most 60 minutes. A passing small local fixture does not prove either target.

## Cutover

Only after the rehearsal report is approved:

1. Disable and verify the freeze of legacy writes.
2. Take the final consistent backup and record its identity.
3. Repeat the approved conversion and reconciliation on new target paths.
4. Deploy the locked production build on the selected persistent host.
5. Check health, fresh login, role/branch access, dashboard, reports, CSV, receipts, and critical read paths before opening writes.
6. Open Next.js writes and keep the legacy runtime/database frozen and read-only.
7. Observe and reconcile one complete business-day close: sales, repairs, wallets, receivables, cash, and reports.
8. Archive the legacy runtime only after owner acceptance and retention requirements are recorded.

## Failure and rollback

- Before any Next.js production write: restore traffic to the frozen legacy application/database.
- After any accepted Next.js write: freeze both systems, preserve a new target backup, then repair forward or perform an operator-reviewed reverse reconciliation. Never restore the old snapshot over accepted new transactions.
- On failed integrity, reconciliation, auth, restore, or contention checks: do not open writes. Preserve artifacts and record the exact failed gate.

## Minimum monitoring

Monitor generic request failures, SQLite busy/conflict rates, disk space, login failures, last successful backup, last verified restore, and database health. Logs must not contain database paths, SQL, password hashes, credentials, or customer rows.

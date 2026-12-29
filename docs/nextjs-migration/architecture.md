# J-Sparepart target architecture

Date: 2026-09-09. Proposed architecture; see [PRD](prd.md), [plan](plan.md), [roadmap](roadmap.md).

## Decision

Build a single Next.js App Router application at the current scaffold root. React Server Components read through server-only domain functions and Prisma. Small Client Components handle line-item editors, scanning, dialogs and refresh. Server Actions perform authenticated mutations; Route Handlers serve NextAuth, JSON lookups, health and CSV. No internal HTTP hop between Server Components and their own database services.

```mermaid
flowchart TD
  B[Browser: Indonesian workspace and receipts] --> N[Next.js pages and client controls]
  N --> A[NextAuth Credentials and JWT]
  N --> S[Server Actions and Route Handlers]
  S --> P[Fresh user, role and branch authorization]
  P --> D[Domain functions: stock, sales, repairs, finance]
  D --> O[Prisma with local SQLite adapter]
  O --> Q[(Persistent SQLite file)]
  Q --> R[Verified backup and restore]
```

Alternatives considered: keeping FastAPI behind Next.js duplicates deployments and auth boundaries; a live incremental route cutover risks two writers using incompatible money/date representations. Choose parallel development on copies and one maintenance-window cutover. SQLite remains the requested database.

## Stack and verified guidance

The scaffold's verified installed contract is Next.js 16.3.4, React 19.2.8, Prisma 7.10.0 with `prisma7.config.ts`, and next-auth 4.24.15 using v4 APIs. Preserve the existing lockfile and these APIs through the initial compatibility smoke tests; do not mix Auth.js v5 examples. Tailwind and shadcn/ui remain the existing scaffold choices.

| Component | Design choice and evidence |
|---|---|
| Next.js | Server-side checks on each action/handler; layout checks alone are insufficient. [Official auth guide](https://nextjs.org/docs/app/guides/authentication) retrieved through Context7 |
| NextAuth v4 | next-auth 4.24.15 Credentials authenticates existing users; Prisma owns user persistence. JWT sessions explicitly selected; no OAuth Account/VerificationToken tables or auth adapter needed. Use only [v4 Credentials provider](https://next-auth.js.org/providers/credentials) APIs. |
| Prisma + SQLite | Prisma 7.10.0 uses the existing `prisma7.config.ts`, a SQLite datasource, and the local adapter selected during T01. [SQLite connector](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite) |
| Schema baseline | Existing copied tables receive an inspected baseline marked applied, followed by reviewed migrations. [Baselining](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/baselining) |
| shadcn/ui | Generate only needed local primitives; Next.js setup supports App Router, Tailwind and `@/*`. [Next.js installation](https://ui.shadcn.com/docs/installation/next) |
| Tailwind CSS | Compile CSS using the current PostCSS integration and `@import "tailwindcss"`; migrate the design tokens to CSS variables. [Next.js guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs) |
| SQLite operations | Local disk, WAL checkpoint/backup handling and a single writer at a time. WAL does not create row locks. [SQLite WAL](https://sqlite.org/wal.html) |

Research date: 2026-09-09; installed-contract reconciliation: 2026-09-10. Context7 supplied the original authorization guidance. The exact installed package versions above were verified from the current scaffold; T01 still must prove the Node engine, native adapter, production build, and runtime combination on the deployment OS.

## File boundaries

The application scaffold already lives at the target root. Paths below describe the implementation destinations; this planning task does not create them.

```text
./
  package.json, package-lock.json, next.config.ts, tsconfig.json
  prisma7.config.ts, prisma/schema.prisma, prisma/migrations/
  auth.ts
  app/layout.tsx, app/globals.css
  app/login/page.tsx
  app/(workspace)/layout.tsx
  app/(workspace)/page.tsx
  app/(workspace)/{cabang,users,pelanggan,sparepart,jasa,wallet}/page.tsx
  app/(workspace)/{penjualan,service,topup,retur,piutang,kas-masuk,kas-keluar,laporan}/page.tsx
  app/(print)/penjualan/cetak/[id]/page.tsx
  app/(print)/service/cetak/[id]/page.tsx
  app/api/auth/[...nextauth]/route.ts
  app/api/..., app/laporan/export/route.ts, app/health/route.ts
  components/ui/                      # only used shadcn primitives
  components/{app-shell,line-items,barcode-scanner,receipt}.tsx
  lib/server/{db,access,passwords,money,stock,nota,master,sales,repairs,topups,returns,receivables,cash,reports}.ts
  lib/server/actions/                 # thin per-domain Server Actions
  generated/prisma/                  # generated output, never hand-edited
  scripts/{inspect-legacy,convert-legacy,reconcile,restore-check}.ts
  tests/{migration,auth,access,master,sales,repairs,topups,finance,reports}.test.ts
  e2e/{workspace,transactions,print}.spec.ts
  public/images/logo.png
```

Keep domain modules as functions, not repository/service factory hierarchies. No generic CRUD framework or global client-state store. URL query parameters hold filters/page/selected branch. Preserve legacy query keys at routing boundaries; typed domain functions use camelCase.

The current `schemas/` Pydantic classes are not imported by the route handlers. Treat them as supporting reference, not the authoritative input contract; trace actual form parameters and consumers when defining the new validated DTOs.

## Authentication and authorization

`auth.ts` uses next-auth v4 username/password Credentials. `authorize` validates bounded strings, finds `User` by exact legacy username, verifies the stored hash, checks `aktif`, and returns a string representation of the integer ID. Set session lifetime to the existing 24 hours. NextAuth handles auth cookies/CSRF; require HTTPS, secure HttpOnly SameSite cookies, an environment secret and same-origin POSTs. Rate-limit failed login attempts per account and client at the single-host ingress; no Redis required.

Password verification supports bcrypt plus Werkzeug `pbkdf2:sha256` and `scrypt` formats. Use Node crypto for PBKDF2/scrypt with exact format parameters, bounded work factors and constant-time comparison; use a maintained bcrypt package for bcrypt. Generate synthetic reference hashes in Python for Unicode, long passwords, wrong passwords and malformed/unsupported formats. Never compare a new randomly salted hash to a stored string. Preserve hash bytes during data migration. Initially keep legacy hashes after successful login to simplify rollback; a later controlled rehash may retain a verified rollback-compatible bcrypt format. No bulk reset/default password.

JWT contains user ID and an `authVersion`. At every protected read/mutation, `requireActor()` fetches the current user and verifies active status and version; authorization uses current role/branch, not stale JWT claims. Increment `authVersion` on password changes, deactivation/reactivation and role changes. No old Starlette sessions migrate; all users sign in again at cutover. NextAuth sign-out clears its session; old `/logout` GET shows a POST sign-out confirmation.

```ts
type Role = "admin" | "kasir" | "teknisi";
type Actor = { id: number; role: Role; branchId: number | null };
type Scope = { branchId: number | null }; // null only for admin aggregate reads
// requireActor(): Promise<Actor> -- rejects inactive/version-mismatched sessions
// readScope(actor: Actor, requested?: number): Scope
// writeBranch(actor: Actor, requested?: number): number -- requires one branch
// requireRole(actor: Actor, allowed: readonly Role[]): void
```

The actor is constructed only on the server, never accepted from client JSON. Every object query includes an authorized branch or checks ownership before exposing results. Non-admin missing branch is denied, never interpreted as all branches. Inside write transactions recheck relevant ownership and active references. Global jasa is the sole catalog exception.

## Data model and mapping

Preserve integer IDs and legacy table/column names through `@@map`/`@map`; names below are proposed Prisma model names. Introspect the real copy first: SQLAlchemy declarations are evidence, not proof of physical schema. Keep nullable columns nullable until data audit proves safe tightening.

| Existing table -> Prisma model | Fields to preserve and relationships |
|---|---|
| `cabang` -> Cabang | id, nama, alamat, telepon, aktif, created_at; parent of branch-bound data |
| `user` -> User | id, username, password, nama_lengkap, role, nullable cabang_id, aktif, created_at; author and technician relations are separately named |
| `pelanggan` -> Pelanggan | id, nama, no_hp, alamat, cabang_id, created_at; no relation from existing sale customer strings |
| `sparepart` -> Sparepart | id, kode, nama, harga_beli, harga_jual, stok, cabang_id, created_at |
| `jasa_service` -> JasaService | id, nama, harga, created_at; global catalog |
| `wallet` -> Wallet | id, nama, stok_saldo, biaya_admin_default, cabang_id |
| `penjualan` -> Penjualan | id, no_nota, tanggal, pelanggan text, total, diskon, laba, status_pembayaran, dibayar, sisa, cabang_id, user_id, status |
| `penjualan_item` -> PenjualanItem | id, penjualan_id, sparepart_id, jumlah, harga_beli, harga_jual, subtotal, laba; immutable price snapshots |
| `pembayaran_piutang` -> PembayaranPiutang | id, penjualan_id, tanggal, nominal, user_id; each installment remains distinct |
| `service` -> Service | id, no_nota, tanggal, pelanggan text, no_hp, merk_hp, kerusakan, teknisi_id, total_jasa, total_sparepart, laba_jasa, laba_sparepart, total, cabang_id, user_id, status |
| `service_sparepart` -> ServiceSparepart | id, service_id, sparepart_id, jumlah, harga_beli, harga_jual, subtotal, laba |
| `service_jasa` -> ServiceJasa | id, service_id, jasa_id, harga snapshot |
| `kas_masuk` -> KasMasuk | id, tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id; legacy reference is polymorphic |
| `kas_keluar` -> KasKeluar | id, tanggal, keperluan, nominal, keterangan, cabang_id, user_id; there is NO legacy referensi_id column |
| `retur` -> Retur | id, no_retur, tanggal, tipe, referensi_id, referensi_tipe, sparepart_id, jumlah, nominal, keterangan, cabang_id, user_id |
| `top_up` -> TopUp | id, no_nota, tanggal, pelanggan text, wallet_id, nominal label, biaya_admin margin, total_bayar selling price, user_id, cabang_id; cost = total_bayar - biaya_admin |

Target additions are limited to integrity requirements:

- `User.authVersion Int @default(0)`; `Penjualan.initialPayment` makes DP explicit, backfilled from `dibayar - sum(history.nominal)` after reconciliation.
- Direct nullable unique foreign keys on cash-in for `saleId`, `serviceId`, `topUpId`, `paymentId`; exactly one source on automatic entries, none on manual. `saleId` denotes initial sale payment only. Keep legacy source columns for historical evidence.
- Cash-out gets nullable unique `returnId`, nullable `walletId`, and `origin` (`manual`, `return`, `wallet_refill`, `wallet_adjustment`, `legacy_unresolved`). Multiple refills per wallet are allowed; return link is unique. Refill/adjustment rows record their amount and reason; they cannot be independently deleted. Block correction of unresolved legacy automatic entries until mapped.
- `NotaSequence(branchId, prefix, businessDate, value)` composite primary key; initialize from the maximum parsed historical sequence, not row counts. Keep receipt uniqueness per branch and transaction kind; duplicate legacy receipt strings need reviewed resolution before constraint creation.
- `MutationRequest(actorId, key, kind, payloadHash, resultId, createdAt)` with unique `(actorId,key)`. Claim key and complete domain writes in the same transaction. Replays with the same payload return the recorded result; changed payload conflicts. It is small durable duplicate protection, not a job queue.

Add restrictive foreign keys on referenced master data and explicit cascades only for transaction-owned detail/history after domain reversal. Use database checks for roles/statuses/positive quantities/nonnegative balances and source-link consistency. Prisma schemas alone cannot express every check: keep raw SQL constraints/indexes in reviewed migrations. Branch matching of cross-table references is also validated by domain code.

Normalize branch names, wallet names and sparepart codes for the existing case-insensitive uniqueness intent (trim + declared case-fold function), persist normalized keys and enforce uniqueness. Inventory actual non-ASCII collisions before imposing a new rule; never merge records automatically. Username matching remains as the existing login does, without case-folding.

## Money, timestamps and schema conversion

Use SQLite INTEGER / Prisma BigInt for all money, in hundredths of a rupiah. TypeScript calculations use bigint; JSON and form DTOs use decimal strings. This avoids both floating-point drift and 32-bit `Int` monetary overflow. Price times positive integer quantity and all sums must remain within signed 64-bit database range. No `Number(bigint)` for totals or CSV. Profit may be signed; balances and payment amounts have field-specific checks.

The conversion is explicitly `scale = 100`: legacy `98000.0` rupiah becomes stored `9800000n`, serialized as `"98000.00"`, and displayed as `Rp 98.000`. It must never display as Rp9,800,000. Existing whole-rupiah screens truncate floats; the target preserves verified fractional values instead of truncating them (for example `98000.25` becomes `9800025n`, displayed as `Rp 98.000,25`). Reconciliation compares legacy rupiah to target integers divided by 100, never their raw storage values.

Import legacy floats using an explicit decimal conversion and half-up rounding to two places; report every changed value and aggregate rounding difference. Reject nonfinite, overrange and unapproved higher-precision values. Do not recalculate historical price snapshots from today's catalog. Verify stored totals and formula differences separately; do not silently rewrite history merely to make equations pass.

Legacy dates mix UTC defaults with local timestamps. T01 inventories storage formats and actual legacy host timezone. Preserve raw values in the sealed source backup; conversion uses an explicit per-field policy, flags ambiguous rows, and produces UTC ISO timestamps accepted by the selected driver. New events use UTC instants; reporting intervals use `APP_TIMEZONE`, half-open `[start,nextDay)` bounds and explicit business dates for receipt numbers. Validate midnight/month-end data before cutover. The Prisma adapter's timestamp mode is not a timezone migration tool.

Sequence for each rehearsal: consistent backup -> read-only audit -> copy baseline -> explicit money/date conversion -> additive integrity migration -> reconcile. The copied database initially matches legacy schema, so mark only the inspected legacy baseline as applied. Apply later migrations normally. A fresh database applies the baseline plus the same conversions/integrity DDL against empty tables. Compare final schema including raw SQL checks/indexes. Never use `db push --accept-data-loss`, reset or `migrate dev` against operational data.

## Transaction boundaries

Use one Prisma transaction per business command, no network calls inside. Lock timeout is bounded; retry only an entire rolled-back transaction on recognized SQLite busy/conflict errors (maximum three attempts). A persistent operation key protects retries after ambiguous network responses. Conditional SQL updates enforce stock/balance availability; verify affected-row count is one. SQLite WAL improves reader/writer coexistence but does not substitute for those conditions.

```sql
UPDATE sparepart SET stok = stok - :quantity
WHERE id = :id AND cabang_id = :branch AND stok >= :quantity;
```

Bind parameters, reject quantity <=0 before executing, and keep the update in the same transaction as items, cash, sequence allocation and operation key. Concurrent requests for the last item must yield one success and one insufficient-stock result.

| Command | Atomic effects |
|---|---|
| Create sale/manual debt | Allocate receipt, compute server totals, deduct stock if any, save snapshots and initial payment, create linked cash-in if paid |
| Delete sale/debt | Validate dependent returns first; restore item stock, remove linked cash/history/details and parent; reject dependent references requiring prior reversal |
| Create/edit repair | Deduct parts at intake; on edit restore old parts then deduct new branch-valid parts; replace snapshots; sync completed cash entry |
| Complete repair | Conditional `proses -> selesai`; no cash effect; repeat completion returns existing result |
| Pay repair | Admin only; conditional `selesai -> dibayar`; create one linked cash-in; repeat payment returns existing result |
| Delete repair | Reverse stock and completed cash together; reject unresolvable dependencies |
| Top-up create/edit/delete | Deduct cost; edit restores old cost then deducts new cost (including wallet/branch moves); sync cash; delete restores original cost |
| Refill/correct wallet | Update wallet and typed cash-out/in effect together; positive refill uses cash-out, admin downward correction uses cash-in and cannot overdraw |
| Return create/delete | Customer adds stock and linked refund cash-out; supplier subtracts stock; cancellation inverses both or fully rolls back |
| Installment create/edit/delete | Update exact history and linked cash row; recompute sale paid/sisa from DP plus history in transaction |
| Manual cash delete | Only `manual` origin; no dependent wallet or return balance effect |

Do not reproduce broad description-based cash deletion. Preserve standalone returns (reference is optional); when supplied, reference must exist in the same branch and include the selected part. Prevent duplicate linked returns exceeding original quantity. Historical returns without enough linkage remain identifiable and require review before dependent transaction deletion.

## Request and route contracts

Use string money such as `"98000.00"`, integer IDs/quantities, ISO dates, and explicit enum strings. Server recalculates totals from catalog snapshots/authorized cost inputs. Client totals are previews only.

```ts
type SaleInput = {
  branchId?: number; customer: string;
  items: { sparepartId: number; quantity: number }[];
  discount: string; paymentMode: "lunas" | "kasbon"; paid: string;
  operationKey: string;
};
type TopUpInput = {
  branchId?: number; walletId: number; customer: string;
  nominal: string; cost: string; sellingPrice: string; operationKey: string;
};
type Result<T> = { ok: true; data: T } | {
  ok: false; code: "VALIDATION" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT";
  message: string; fields?: Record<string, string>;
};
// createSale(actor: Actor, input: SaleInput): Promise<{ id: number; receipt: string }>
// createTopUp(actor: Actor, input: TopUpInput): Promise<{ id: number; receipt: string }>
```

Authentication failures produce sign-in navigation for pages and 401 for APIs; forbidden roles return 403; foreign-branch object IDs return 404; invalid payloads 422; stock/duplicate/stale conflicts 409. Unexpected errors return a generic Indonesian message plus a request ID, not SQL or credentials.

| Legacy surface | Target |
|---|---|
| `/`, `/dashboard` | Workspace dashboard and redirect alias preserving query filters |
| Six master and eight operational list URLs | Keep `/cabang`, `/users`, `/pelanggan`, `/sparepart`, `/jasa`, `/wallet`, `/penjualan`, `/service`, `/topup`, `/retur`, `/piutang`, `/kas-masuk`, `/kas-keluar`, `/laporan` |
| `/penjualan/tambah`, `/service/tambah`, `/topup/tambah`, `/retur/tambah` | Keep deep-link create pages using shared form components |
| Existing detail/history JSON routes | Keep read Route Handlers for `/penjualan/detail/[id]`, `/service/detail/[id]`, `/topup/detail/[id]`, `/piutang/detail/[id]`, `/piutang/history/[id]` |
| `/api/sparepart/[cabang_id]`, scan, pelanggan, jasa, wallet | Preserve paths and consumed keys; output monetary fields as documented strings and update all migrated consumers together |
| `/penjualan/cetak/[id]`, `/service/cetak/[id]` | Server-rendered protected print routes; no sidebar |
| `/laporan/export`, `/health` | Authorized CSV and minimal health/readiness response |
| Legacy add/edit/pay/complete/delete POST forms and destructive GETs | Server Actions replace HTMX transport. No external write-client compatibility assumed; inventory any external consumers before retiring endpoints |

Do not preserve HTMX partial/OOB responses or Jinja `url_for` monkey patches. Replace them with React rendering and server result messages. Authorization applies to every retained read alias.

## UI, deployment and recovery

Use shadcn Button, Input, Label, Native Select/Select, Table, Dialog, AlertDialog, Sheet, DropdownMenu, Badge and pagination only where used. Native date inputs cover report filters. Keep scanner as a client-only, locally bundled `html5-qrcode` dependency after browser compatibility verification; offer manual lookup when camera permission is denied and release camera resources on close. Copy the existing logo; replace remote avatar lookup with local initials, avoiding transmission of staff names.

Deploy a single Node process behind TLS with a writable local data volume outside `public/` and application build output. The absolute DB location is resolved once and shared by CLI and runtime. Migrations run as a release step, never on ordinary request/import. Operational settings: `DATABASE_URL`, `AUTH_SECRET`, canonical auth origin, `APP_TIMEZONE`, backup directory and restrictive file permissions. Check runtime Node engines/native SQLite builds during T01. Do not deploy local SQLite to ephemeral function disks or a network share.

Back up with the SQLite online backup mechanism, not an uncoordinated copy of only the `.db` file while WAL is active. Test integrity and restore on a separate path, with access-controlled off-host retention. Monitor request failures, transaction conflicts, disk space, last verified backup and login failures without sensitive data. Health checks test database readability; startup/cutover also tests write capability on a disposable fixture.

Before enabling new writes, rollback is restoring the old app and its frozen untouched database. After new writes, restoring that old snapshot would lose accepted transactions: freeze both systems, back up the new database and repair forward, or perform a reconciled reverse export under operator supervision. Do not promise automatic lossless downgrade of converted schema. T09 must rehearse this distinction and retain the old system read-only until acceptance.

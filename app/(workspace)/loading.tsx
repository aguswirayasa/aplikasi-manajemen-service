export default function WorkspaceLoading() {
  return (
    <section className="flex flex-col gap-6" aria-busy="true" aria-label="Memuat workspace">
      <div className="space-y-3">
        <div className="h-3 w-36 animate-pulse rounded bg-muted" />
        <div className="h-8 w-64 animate-pulse rounded bg-muted" />
        <div className="h-4 w-full max-w-xl animate-pulse rounded bg-muted" />
      </div>
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="mb-6 h-6 w-44 animate-pulse rounded bg-muted" />
        <div className="h-11 w-full animate-pulse rounded bg-muted" />
        <div className="mt-4 h-56 w-full animate-pulse rounded-lg bg-muted" />
      </div>
      <p className="sr-only">Memuat data workspace…</p>
    </section>
  );
}

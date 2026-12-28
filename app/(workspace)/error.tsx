"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function WorkspaceError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("Workspace render error", error);
  }, [error]);

  return (
    <section className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-xl border border-destructive/20 bg-card px-6 py-12 text-center" role="alert">
      <AlertTriangle aria-hidden="true" className="text-destructive" />
      <h2 className="text-xl font-semibold text-sidebar">Workspace tidak dapat dimuat</h2>
      <p className="text-sm text-muted-foreground">Terjadi gangguan saat mengambil data. Coba muat ulang bagian ini.</p>
      <Button type="button" onClick={() => retry()}>Coba lagi</Button>
    </section>
  );
}

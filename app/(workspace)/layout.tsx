import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { AppShell } from "../../components/app-shell";
import { AuthenticationError, requireActor } from "../../server/access";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  let actor;
  try {
    actor = await requireActor();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    throw error;
  }

  return <AppShell actor={actor}>{children}</AppShell>;
}

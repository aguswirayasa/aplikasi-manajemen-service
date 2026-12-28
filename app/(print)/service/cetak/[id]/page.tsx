import { notFound, redirect } from "next/navigation";

import { Receipt } from "@/components/receipt";
import { getRepair } from "@/lib/server/queries/operations";
import { AuthenticationError, requireActor } from "@/server/access";

type Context = { params: Promise<{ id: string }> };

export default async function ServicePrintPage({ params }: Context) {
  let actor;
  try {
    actor = await requireActor();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    throw error;
  }
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const detail = await getRepair(actor, id);
  if (!detail) notFound();
  return <Receipt kind="service" data={detail} />;
}

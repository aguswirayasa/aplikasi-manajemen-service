import { notFound, redirect } from "next/navigation";

import { Receipt } from "@/components/receipt";
import { getSale } from "@/lib/server/queries/operations";
import { AuthenticationError, requireActor } from "@/server/access";

type Context = { params: Promise<{ id: string }> };

export default async function SalePrintPage({ params }: Context) {
  let actor;
  try {
    actor = await requireActor();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    throw error;
  }
  if (actor.role !== "admin") notFound();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const detail = await getSale(actor, id);
  if (!detail) notFound();
  return <Receipt kind="sale" data={detail} />;
}

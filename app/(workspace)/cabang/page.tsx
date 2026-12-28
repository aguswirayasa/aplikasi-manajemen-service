import { notFound } from "next/navigation";

import { MasterPage } from "@/components/master-page";
import { listBranchOptions, listMaster } from "@/lib/server/master";
import { requireActor } from "@/server/access";

type SearchParams = Promise<{ search?: string; page?: string }>;

export default async function CabangPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  if (actor.role !== "admin") notFound();
  const params = await searchParams;
  const data = await listMaster(actor, "cabang", { search: params.search ?? "", page: Number(params.page) > 0 ? Number(params.page) : 1 });
  const branches = await listBranchOptions(actor);
  return <MasterPage actor={actor} kind="cabang" data={data} branches={branches} search={params.search ?? ""} />;
}

import { notFound } from "next/navigation";

import { MasterPage } from "@/components/master-page";
import { listBranchOptions, listMaster } from "@/lib/server/master";
import { requireActor } from "@/server/access";

type SearchParams = Promise<{ search?: string; page?: string; cabang_id?: string }>;

export default async function UsersPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  if (actor.role !== "admin") notFound();
  const params = await searchParams;
  const branchId = Number(params.cabang_id) > 0 ? Number(params.cabang_id) : undefined;
  const data = await listMaster(actor, "users", { search: params.search ?? "", page: Number(params.page) > 0 ? Number(params.page) : 1, branchId });
  const branches = await listBranchOptions(actor);
  return <MasterPage actor={actor} kind="users" data={data} branches={branches} search={params.search ?? ""} branchId={branchId} />;
}

import { MasterPage } from "@/components/master-page";
import { listBranchOptions, listMaster } from "@/lib/server/master";
import { requireActor } from "@/server/access";

type SearchParams = Promise<{ search?: string; page?: string; cabang_id?: string }>;

export default async function SparepartPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  const params = await searchParams;
  const branchId = actor.role === "admin" && Number(params.cabang_id) > 0 ? Number(params.cabang_id) : undefined;
  const data = await listMaster(actor, "sparepart", { search: params.search ?? "", page: Number(params.page) > 0 ? Number(params.page) : 1, branchId });
  const branches = await listBranchOptions(actor);
  return <MasterPage actor={actor} kind="sparepart" data={data} branches={branches} search={params.search ?? ""} branchId={branchId} />;
}

import { notFound } from "next/navigation";
import { WalletBalanceActions } from "@/components/wallet-balance-actions";
import { MasterPage } from "@/components/master-page";
import { listBranchOptions, listMaster, type WalletDto } from "@/lib/server/master";
import { requireActor } from "@/server/access";

type SearchParams = Promise<{ search?: string; page?: string; cabang_id?: string }>;

export default async function WalletPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  if (actor.role !== "admin") notFound();
  const params = await searchParams;
  const branchId = actor.role === "admin" && Number(params.cabang_id) > 0 ? Number(params.cabang_id) : undefined;
  const data = await listMaster(actor, "wallet", { search: params.search ?? "", page: Number(params.page) > 0 ? Number(params.page) : 1, branchId });
  const branches = await listBranchOptions(actor);
  const wallets = data.items.map((item) => {
    const wallet = item as WalletDto;
    return { id: wallet.id, nama: wallet.nama, stokSaldo: wallet.stokSaldo };
  });
  return <div className="flex flex-col gap-6"><MasterPage actor={actor} kind="wallet" data={data} branches={branches} search={params.search ?? ""} branchId={branchId} /><WalletBalanceActions actor={actor} wallets={wallets} /></div>;
}
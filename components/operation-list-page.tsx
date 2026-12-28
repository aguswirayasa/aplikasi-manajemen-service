import { notFound } from "next/navigation";
import { OperationList, type OperationKind, type OperationListData, type OperationRecord } from "@/components/operations-list";
import { listBranchOptions } from "@/lib/server/master";
import {
  listCashIn,
  listCashOut,
  listReceivables,
  listRepairs,
  listReturns,
  listSales,
  listTopUps,
  type OperationListOptions,
} from "@/lib/server/queries/operations";
import { requireActor } from "@/server/access";

type SearchValue = string | string[] | undefined;
export type OperationalSearchParams = Promise<Record<string, SearchValue>>;

function one(value: SearchValue): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function positive(value: string): number | undefined {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

export async function OperationListPage({ kind, searchParams }: { kind: OperationKind; searchParams: OperationalSearchParams }) {
  const actor = await requireActor();
  if (kind !== "repairs" && actor.role !== "admin") notFound();
  const params = await searchParams;
  const requestedBranch = actor.role === "admin" ? positive(one(params.cabang_id)) : undefined;
  const options: OperationListOptions = {
    search: one(params.search),
    branchId: requestedBranch,
    page: positive(one(params.page)),
    status: one(params.status),
    type: one(params.type),
    referenceType: one(params.reference_type),
    from: one(params.from),
    to: one(params.to),
  };
  const data = kind === "sales"
    ? await listSales(actor, options)
    : kind === "repairs"
      ? await listRepairs(actor, options)
      : kind === "topups"
        ? await listTopUps(actor, options)
        : kind === "returns"
          ? await listReturns(actor, options)
          : kind === "receivables"
            ? await listReceivables(actor, options)
            : kind === "cashIn"
              ? await listCashIn(actor, options)
              : await listCashOut(actor, options);
  const branches = await listBranchOptions(actor);
  const listData: OperationListData = {
    items: data.items as unknown as OperationRecord[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  };
  return <OperationList kind={kind} data={listData} actor={actor} branches={branches} search={options.search ?? ""} branchId={requestedBranch} status={options.status} type={options.type} referenceType={options.referenceType} from={options.from} to={options.to} />;
}

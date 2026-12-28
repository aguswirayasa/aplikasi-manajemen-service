import { notFound } from "next/navigation";

import { OperationFormPage, type FormInitial, type FormKind, type FormLookups } from "@/components/operation-form";
import {
  getReceivable,
  getRepair,
  getTopUp,
  lookupOperationalData,
} from "@/lib/server/queries/operations";
import { requireActor } from "@/server/access";

type SearchValue = string | string[] | undefined;
export type OperationalFormSearchParams = Promise<Record<string, SearchValue>>;

function one(value: SearchValue): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function positive(value: string): number | undefined {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

function decimal(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" && value !== "—" ? value : undefined;
}

function lines(value: unknown): Array<{ sparepartId: number; quantity: number }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as { sparepartId?: unknown; quantity?: unknown };
    const sparepartId = Number(item.sparepartId);
    const quantity = Number(item.quantity);
    return Number.isSafeInteger(sparepartId) && sparepartId > 0 && Number.isSafeInteger(quantity) && quantity > 0 ? [{ sparepartId, quantity }] : [];
  });
}

async function initialFor(kind: FormKind, id: number | undefined, actor: Awaited<ReturnType<typeof requireActor>>): Promise<FormInitial | undefined> {
  if (!id || kind === "sales" || kind === "returns" || kind === "cashIn" || kind === "cashOut") return undefined;
  if (kind === "repairs") {
    const detail = await getRepair(actor, id);
    if (!detail) notFound();
    return {
      id: detail.id,
      branchId: detail.branchId,
      customer: detail.customer,
      phone: detail.phone,
      device: detail.device,
      problem: detail.problem,
      technicianId: detail.technicianId,
      items: lines(detail.parts),
      jasaIds: detail.jasa.map((item) => item.jasaId),
    };
  }
  if (kind === "topups") {
    const detail = await getTopUp(actor, id);
    if (!detail) notFound();
    return {
      id: detail.id,
      branchId: detail.branchId,
      customer: detail.customer,
      walletId: detail.walletId,
      nominal: decimal(detail.nominal),
      cost: decimal(detail.cost),
      sellingPrice: decimal(detail.sellingPrice),
    };
  }
  const detail = await getReceivable(actor, id);
  if (!detail) notFound();
  return {
    id: detail.id,
    branchId: detail.branchId,
    customer: detail.customer,
    total: decimal(detail.total),
    initialPayment: decimal(detail.initialPayment),
  };
}

export async function OperationFormRoute({ kind, searchParams }: { kind: FormKind; searchParams: OperationalFormSearchParams }) {
  const actor = await requireActor();
  if (kind !== "repairs" && actor.role !== "admin") notFound();
  const params = await searchParams;
  const requestedBranch = actor.role === "admin" ? positive(one(params.cabang_id)) : actor.branchId ?? undefined;
  const id = positive(one(params.id));
  const initial = await initialFor(kind, id, actor);
  const selectedBranch = requestedBranch ?? initial?.branchId;
  const firstLookups = await lookupOperationalData(actor, selectedBranch);
  const branch = selectedBranch ?? firstLookups.branches[0]?.id;
  const lookups = branch === selectedBranch ? firstLookups : await lookupOperationalData(actor, branch);
  const withDefaultBranch: FormLookups = lookups;
  const formInitial = branch ? { ...initial, branchId: branch } : initial;
  return <OperationFormPage kind={kind} actor={actor} lookups={withDefaultBranch} initial={formInitial} />;
}

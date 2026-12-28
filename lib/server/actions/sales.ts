"use server";

import { requireActor } from "../../../server/access";
import { createManualDebt, createSale, deleteSale, type ManualDebtInput, type SaleInput } from "../sales";
import { safeOperationAction, type OperationActionResult } from "./operation-result";

const salePaths = ["/penjualan", "/piutang", "/kas-masuk", "/sparepart"];

export async function createSaleAction(input: SaleInput): Promise<OperationActionResult<{ id: number; receipt: string }>> {
  return safeOperationAction(async () => createSale(await requireActor(), input), salePaths);
}

export async function deleteSaleAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => deleteSale(await requireActor(), input), salePaths);
}

export async function createManualDebtAction(input: ManualDebtInput): Promise<OperationActionResult<{ id: number; receipt?: string }>> {
  return safeOperationAction(async () => createManualDebt(await requireActor(), input), salePaths);
}

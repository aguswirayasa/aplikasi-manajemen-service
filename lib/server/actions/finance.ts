"use server";

import { requireActor } from "../../../server/access";
import { createManualCash, deleteManualCash } from "../cash";
import { deletePayment, editDebt, savePayment } from "../receivables";
import { createReturn, deleteReturn, type ReturnInput } from "../returns";
import { safeOperationAction, type OperationActionResult } from "./operation-result";

const returnPaths = ["/retur", "/sparepart", "/kas-masuk", "/kas-keluar"];
const receivablePaths = ["/piutang", "/kas-masuk"];
const cashInPaths = ["/kas-masuk"];
const cashOutPaths = ["/kas-keluar"];

export async function createReturnAction(input: ReturnInput): Promise<OperationActionResult<{ id: number; receipt: string }>> {
  return safeOperationAction(async () => createReturn(await requireActor(), input), returnPaths);
}

export async function deleteReturnAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => deleteReturn(await requireActor(), input), returnPaths);
}

export async function savePaymentAction(input: { id?: number; saleId: number; amount: string; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => savePayment(await requireActor(), input), receivablePaths);
}

export async function deletePaymentAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => deletePayment(await requireActor(), input), receivablePaths);
}

export async function editDebtAction(input: { id: number; customer: string; total: string; initialPayment: string; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => editDebt(await requireActor(), input), receivablePaths);
}

export async function createManualCashAction(input: { direction: "in" | "out"; branchId?: number; amount: string; description: string; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => createManualCash(await requireActor(), input), input.direction === "in" ? cashInPaths : cashOutPaths);
}

export async function deleteManualCashAction(input: { direction: "in" | "out"; id: number; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => deleteManualCash(await requireActor(), input), input.direction === "in" ? cashInPaths : cashOutPaths);
}

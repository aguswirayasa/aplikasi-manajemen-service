"use server";

import { requireActor } from "../../../server/access";
import { completeRepair, deleteRepair, payRepair, saveRepair, type RepairInput } from "../repairs";
import { safeOperationAction, type OperationActionResult } from "./operation-result";

const repairPaths = ["/service", "/kas-masuk", "/sparepart"];

export async function saveRepairAction(input: RepairInput): Promise<OperationActionResult<{ id: number; receipt: string }>> {
  return safeOperationAction(async () => saveRepair(await requireActor(), input), repairPaths);
}

export async function completeRepairAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number; status: "selesai" }>> {
  return safeOperationAction(async () => completeRepair(await requireActor(), input), repairPaths);
}

export async function payRepairAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number; status: "dibayar" }>> {
  return safeOperationAction(async () => payRepair(await requireActor(), input), repairPaths);
}

export async function deleteRepairAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => deleteRepair(await requireActor(), input), repairPaths);
}

"use server";

import { requireActor } from "../../../server/access";
import { correctWallet, createTopUp, deleteTopUp, editTopUp, refillWallet, type TopUpInput } from "../topups";
import { safeOperationAction, type OperationActionResult } from "./operation-result";

const topUpPaths = ["/topup", "/wallet", "/kas-masuk", "/kas-keluar"];

export async function createTopUpAction(input: TopUpInput): Promise<OperationActionResult<{ id: number; receipt: string }>> {
  return safeOperationAction(async () => createTopUp(await requireActor(), input), topUpPaths);
}

export async function editTopUpAction(input: TopUpInput & { id: number }): Promise<OperationActionResult<{ id: number; receipt: string }>> {
  return safeOperationAction(async () => editTopUp(await requireActor(), input), topUpPaths);
}

export async function deleteTopUpAction(input: { id: number; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => deleteTopUp(await requireActor(), input), topUpPaths);
}

export async function refillWalletAction(input: { walletId: number; amount: string; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => refillWallet(await requireActor(), input), topUpPaths);
}

export async function correctWalletAction(input: { walletId: number; direction: "increase" | "decrease"; amount: string; reason: string; operationKey: string }): Promise<OperationActionResult<{ id: number }>> {
  return safeOperationAction(async () => correctWallet(await requireActor(), input), topUpPaths);
}

"use server";

import { requireActor } from "../../../server/access";
import {
  deleteMaster,
  listMaster,
  saveBranch,
  saveCustomer,
  saveJasa,
  saveSparepart,
  saveUser,
  saveWallet,
  MasterValidationError,
  type MasterKind,
  type MasterItem,
  type MasterListOptions,
  type MasterListResult,
  type SaveBranchInput,
  type SaveCustomerInput,
  type SaveJasaInput,
  type SaveSparepartInput,
  type SaveUserInput,
  type SaveWalletInput,
} from "../master";
import { toSafeMasterActionResult, type MasterActionData, type MasterActionResult } from "./master-result";
export type { MasterActionData, MasterActionErrorCode, MasterActionFailure, MasterActionResult } from "./master-result";

async function safeMasterAction<T extends MasterActionData>(work: () => Promise<T>): Promise<MasterActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    return toSafeMasterActionResult(error) as MasterActionResult<T>;
  }
}

export async function listMasterAction(kind: MasterKind, options: MasterListOptions = {}): Promise<MasterActionResult<MasterListResult<MasterItem>>> {
  return safeMasterAction(async () => listMaster(await requireActor(), kind, options));
}

export async function saveBranchAction(input: SaveBranchInput): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => saveBranch(await requireActor(), input));
}

export async function saveUserAction(input: SaveUserInput): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => saveUser(await requireActor(), input));
}

export async function saveCustomerAction(input: SaveCustomerInput): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => saveCustomer(await requireActor(), input));
}

export async function saveSparepartAction(input: SaveSparepartInput): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => saveSparepart(await requireActor(), input));
}

export async function saveJasaAction(input: SaveJasaInput): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => saveJasa(await requireActor(), input));
}

export async function saveWalletAction(input: SaveWalletInput): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => saveWallet(await requireActor(), input));
}

export async function deleteMasterAction(kind: MasterKind, id: number): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => deleteMaster(await requireActor(), kind, id));
}

/** Browser-facing dispatch kept as a thin server-action boundary for the master forms. */
export async function saveMasterAction(
  kind: MasterKind,
  input:
    | SaveBranchInput
    | SaveUserInput
    | SaveCustomerInput
    | SaveSparepartInput
    | SaveJasaInput
    | SaveWalletInput,
): Promise<MasterActionResult<{ id: number }>> {
  return safeMasterAction(async () => {
    const actor = await requireActor();
    if (kind === "cabang") return saveBranch(actor, input as SaveBranchInput);
    if (kind === "users") return saveUser(actor, input as SaveUserInput);
    if (kind === "pelanggan") return saveCustomer(actor, input as SaveCustomerInput);
    if (kind === "sparepart") return saveSparepart(actor, input as SaveSparepartInput);
    if (kind === "jasa") return saveJasa(actor, input as SaveJasaInput);
    if (kind === "wallet") return saveWallet(actor, input as SaveWalletInput);
    throw new MasterValidationError("Jenis master tidak valid.");
  });
}

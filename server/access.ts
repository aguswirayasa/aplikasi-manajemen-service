import type { Session } from "next-auth";
import { getServerSession } from "next-auth";

import { authOptions, validateAuthEnvironment } from "../auth";
import { prisma } from "../lib/server/db";

export type Role = "admin" | "teknisi";
export type Actor = { id: number; role: Role; branchId: number | null };
export type Scope = { branchId: number | null };

export type AuthUserRecord = {
  id: number;
  username: string;
  password: string;
  namaLengkap: string;
  role: string;
  cabangId: number | null;
  aktif: boolean;
  authVersion: number;
};

type CurrentUserRecord = Pick<AuthUserRecord, "id" | "role" | "cabangId" | "aktif" | "authVersion">;

export class AccessError extends Error {
  constructor(
    message: string,
    public readonly status: 401 | 403 | 404,
    public readonly code: "AUTHENTICATION_REQUIRED" | "FORBIDDEN" | "NOT_FOUND",
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class AuthenticationError extends AccessError {
  constructor() {
    super("Authentication required", 401, "AUTHENTICATION_REQUIRED");
  }
}

export class AccessDeniedError extends AccessError {
  constructor() {
    super("Access denied", 403, "FORBIDDEN");
  }
}

export class NotFoundError extends AccessError {
  constructor() {
    super("Resource not found", 404, "NOT_FOUND");
  }
}

export function isRole(value: unknown): value is Role {
  return value === "admin" || value === "teknisi";
}

function isPositiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function assertActorShape(actor: Actor): asserts actor is Actor {
  if (!actor || !isPositiveId(actor.id) || !isRole(actor.role)) throw new AccessDeniedError();
  if (actor.role !== "admin" && !isPositiveId(actor.branchId)) throw new AccessDeniedError();
  if (actor.branchId !== null && !isPositiveId(actor.branchId)) throw new AccessDeniedError();
}

function requestedBranch(value: unknown): number {
  if (!isPositiveId(value)) throw new AccessDeniedError();
  return value;
}

export function readScope(actor: Actor, requested?: number): Scope {
  assertActorShape(actor);
  if (actor.role === "admin") {
    return { branchId: requested === undefined ? null : requestedBranch(requested) };
  }
  if (requested !== undefined && requested !== actor.branchId) {
    throw new AccessDeniedError();
  }
  if (!isPositiveId(actor.branchId)) throw new AccessDeniedError();
  return { branchId: actor.branchId };
}

export function writeBranch(actor: Actor, requested?: number): number {
  assertActorShape(actor);
  if (actor.role === "admin") {
    return requestedBranch(requested);
  }
  if (requested !== undefined && requested !== actor.branchId) {
    throw new AccessDeniedError();
  }
  if (!isPositiveId(actor.branchId)) throw new AccessDeniedError();
  return actor.branchId;
}

export function requireRole(actor: Actor, allowed: readonly Role[]): void {
  assertActorShape(actor);
  if (!allowed.includes(actor.role)) throw new AccessDeniedError();
}

/** Object detail routes map foreign branch IDs to 404 to avoid cross-branch disclosure. */
export function assertObjectBranch(actor: Actor, objectBranchId: number): void {
  assertActorShape(actor);
  if (!isPositiveId(objectBranchId)) throw new NotFoundError();
  if (actor.role !== "admin" && actor.branchId !== objectBranchId) throw new NotFoundError();
}

async function findCurrentUser(id: number): Promise<CurrentUserRecord | null> {
  return prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true, cabangId: true, aktif: true, authVersion: true },
  });
}

function sessionId(session: Session | null): number | null {
  const id = session?.user?.id;
  if (typeof id !== "string" || !/^[1-9][0-9]*$/.test(id)) return null;
  const parsed = Number(id);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function sessionAuthVersion(session: Session | null): number | null {
  const version = session?.user?.authVersion;
  return typeof version === "number" && Number.isSafeInteger(version) && version >= 0 ? version : null;
}

type ActorDependencies = {
  getSession: () => Promise<Session | null>;
  findUser: (id: number) => Promise<CurrentUserRecord | null>;
};

const productionDependencies: ActorDependencies = {
  getSession: async () => {
    validateAuthEnvironment();
    return getServerSession(authOptions);
  },
  findUser: findCurrentUser,
};

async function requireActorWith(dependencies: ActorDependencies): Promise<Actor> {
  const session = await dependencies.getSession();
  const id = sessionId(session);
  const version = sessionAuthVersion(session);
  if (id === null || version === null) throw new AuthenticationError();

  const user = await dependencies.findUser(id);
  if (
    !user ||
    user.id !== id ||
    !user.aktif ||
    !isRole(user.role) ||
    user.authVersion !== version ||
    !Number.isSafeInteger(user.authVersion) ||
    user.authVersion < 0 ||
    (user.role !== "admin" && !isPositiveId(user.cabangId))
  ) {
    throw new AuthenticationError();
  }

  return { id: user.id, role: user.role, branchId: user.cabangId };
}

/** Freshly re-read the current user; unexpected runtime failures remain framework errors. */
export async function requireActor(): Promise<Actor> {
  return requireActorWith(productionDependencies);
}

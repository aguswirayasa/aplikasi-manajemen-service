import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client";

import { resolveDatabaseUrl } from "../lib/server/db-url";
import { hashPassword } from "../server/passwords";

export type AdminSeedConfig = {
  username: string;
  password: string;
  name: string;
};

export type AdminSeedEnvironment = {
  ADMIN_PASSWORD?: string;
  ADMIN_USERNAME?: string;
  ADMIN_NAME?: string;
};

export function getAdminSeedConfig(env: AdminSeedEnvironment = process.env as AdminSeedEnvironment): AdminSeedConfig {
  const password = env.ADMIN_PASSWORD;
  if (!password) throw new Error("ADMIN_PASSWORD is required to seed an admin account");

  return {
    username: env.ADMIN_USERNAME?.trim() || "admin",
    password,
    name: env.ADMIN_NAME?.trim() || "Administrator",
  };
}

export async function seedAdmin(prisma: PrismaClient, config: AdminSeedConfig) {
  const existing = await prisma.user.findUnique({
    where: { username: config.username },
    select: { id: true, role: true },
  });

  if (existing) {
    if (existing.role !== "admin") {
      throw new Error(`Cannot seed admin username "${config.username}": existing account is not admin`);
    }

    return prisma.user.update({
      where: { id: existing.id },
      data: { namaLengkap: config.name, aktif: true },
    });
  }

  return prisma.user.create({
    data: {
      username: config.username,
      password: await hashPassword(config.password),
      namaLengkap: config.name,
      role: "admin",
      aktif: true,
      cabangId: null,
    },
  });
}

async function main(): Promise<void> {
  const prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: resolveDatabaseUrl() }),
  });

  try {
    const admin = await seedAdmin(prisma, getAdminSeedConfig());
    process.stdout.write(`Admin account ready: ${admin.username}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("seed.ts")) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Admin seed failed"}\n`);
    process.exitCode = 1;
  });
}

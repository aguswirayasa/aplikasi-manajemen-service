import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../generated/prisma/client";
import { resolveDatabaseUrl } from "./db-url";

const globalForPrisma = globalThis as typeof globalThis & {
  __jSparepartPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.__jSparepartPrisma ??
  new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: resolveDatabaseUrl(),
      timeout: 5_000,
    }),
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.__jSparepartPrisma = prisma;

import { prisma } from "../lib/server/db";
import { completeRepair, payRepair, saveRepair, type RepairInput } from "../lib/server/repairs";
import { createReturn, type ReturnInput } from "../lib/server/returns";
import { createSale, createManualDebt, type ManualDebtInput, type SaleInput } from "../lib/server/sales";
import { savePayment, type PaymentInput } from "../lib/server/receivables";
import { createTopUp, type TopUpInput } from "../lib/server/topups";

type Job = {
  command: string;
  actor: { id: number; role: "admin" | "teknisi"; branchId: number | null };
  input: unknown;
};

async function main(): Promise<void> {
  const raw = process.env.DOMAIN_JOB;
  if (!raw) throw new Error("DOMAIN_JOB is required");
  const job = JSON.parse(raw) as Job;

  try {
    let result: unknown;
    switch (job.command) {
      case "sale":
        result = await createSale(job.actor, job.input as SaleInput);
        break;
      case "manualDebt":
        result = await createManualDebt(job.actor, job.input as ManualDebtInput);
        break;
      case "repair":
        result = await saveRepair(job.actor, job.input as RepairInput);
        break;
      case "completeRepair":
        result = await completeRepair(job.actor, job.input as { id: number; operationKey: string });
        break;
      case "payRepair":
        result = await payRepair(job.actor, job.input as { id: number; operationKey: string });
        break;
      case "topup":
        result = await createTopUp(job.actor, job.input as TopUpInput);
        break;
      case "payment":
        result = await savePayment(job.actor, job.input as PaymentInput);
        break;
      case "return":
        result = await createReturn(job.actor, job.input as ReturnInput);
        break;
      default:
        throw new Error("unknown worker command");
    }
    console.log(JSON.stringify({ ok: true, result }));
  } catch (error) {
    const value = error && typeof error === "object" ? error as Record<string, unknown> : {};
    console.log(JSON.stringify({
      ok: false,
      error: {
        name: typeof value.name === "string" ? value.name : undefined,
        status: typeof value.status === "number" ? value.status : undefined,
        code: typeof value.code === "string" ? value.code : undefined,
        message: error instanceof Error ? error.message : String(error),
      },
    }));
    process.exitCode = 0;
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

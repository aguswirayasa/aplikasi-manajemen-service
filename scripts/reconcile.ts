import { reconcileLegacy } from "../lib/server/migration";

export type ReconcileArgs = { sourcePath: string; targetPath: string; policyPath: string };

function argument(args: string[], name: string): string {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  if (!value || value.startsWith("--")) throw new Error(`${name} is required`);
  return value;
}

export function parseReconcileArgs(args: string[] = process.argv.slice(2)): ReconcileArgs {
  return {
    sourcePath: argument(args, "--source"),
    targetPath: argument(args, "--target"),
    policyPath: argument(args, "--policy"),
  };
}

export function runReconcile(args: ReconcileArgs = parseReconcileArgs()) {
  return reconcileLegacy(args.sourcePath, args.targetPath, args.policyPath);
}

function main(): void {
  try {
    process.stdout.write(`${JSON.stringify(runReconcile(), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Reconciliation failed"}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith("reconcile.ts")) main();

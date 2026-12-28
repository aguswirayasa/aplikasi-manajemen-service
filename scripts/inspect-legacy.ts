import { inspectLegacyForCli } from "../lib/server/migration";

export type InspectArgs = { sourcePath: string };

function argument(args: string[], name: string): string {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  if (!value || value.startsWith("--")) throw new Error(`${name} is required`);
  return value;
}

export function parseInspectArgs(args: string[] = process.argv.slice(2)): InspectArgs {
  return { sourcePath: argument(args, "--source") };
}

export function runInspect(args: InspectArgs): ReturnType<typeof inspectLegacyForCli> {
  return inspectLegacyForCli(args.sourcePath);
}

function main(): void {
  try {
    process.stdout.write(`${JSON.stringify(runInspect(parseInspectArgs()), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Inspection failed"}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith("inspect-legacy.ts")) main();

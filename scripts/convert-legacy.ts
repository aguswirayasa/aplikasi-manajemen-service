import { convertLegacy as convert } from "../lib/server/migration";

export type ConvertArgs = {
  sourcePath: string;
  targetPath: string;
  policyPath: string;
};

function argument(args: string[], name: string): string {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  if (!value || value.startsWith("--")) throw new Error(`${name} is required`);
  return value;
}

export function parseConvertArgs(args: string[] = process.argv.slice(2)): ConvertArgs {
  return {
    sourcePath: argument(args, "--source"),
    targetPath: argument(args, "--target"),
    policyPath: argument(args, "--policy"),
  };
}

export function convertLegacy(args: ConvertArgs) {
  return convert(args);
}

export function runConvert(args: ConvertArgs = parseConvertArgs()) {
  return convertLegacy(args);
}

function main(): void {
  try {
    process.stdout.write(`${JSON.stringify(runConvert(), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Conversion failed"}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith("convert-legacy.ts")) main();

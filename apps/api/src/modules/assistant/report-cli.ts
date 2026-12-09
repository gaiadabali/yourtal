import { readFileSync } from "node:fs";
import { formatReport, summarise, yesterday } from "./core/report";

/** `pnpm --filter api assistant:report <log file> [YYYY-MM-DD]`: see core/report.ts. */
const [file, day] = process.argv.slice(2);
if (file === undefined || (day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(day))) {
  process.stderr.write("usage: assistant:report <log file> [YYYY-MM-DD]\n");
  process.exitCode = 2;
} else {
  const lines = readFileSync(file, "utf8").split("\n");
  process.stdout.write(`${formatReport(summarise(lines, day ?? yesterday(Date.now())))}\n`);
}

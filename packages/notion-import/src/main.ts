import { todayIn } from "@week/core";
import { formatReport, runImport } from "./import";
import { fetchPages, NotionError } from "./notion";
import { WeekApiError, WeekClient } from "./week-client";

async function main(): Promise<number> {
  const dryRun = process.argv.includes("--dry-run");
  try {
    const client = new WeekClient({
      baseUrl: process.env.WEEK_API_URL,
      token: process.env.WEEK_API_TOKEN,
    });
    const pages = await fetchPages({
      token: process.env.NOTION_TOKEN,
      databaseId: process.env.NOTION_DATABASE_ID,
    });
    const report = await runImport({ pages, client, today: todayIn(new Date()), dryRun });
    console.log(formatReport(report));
    return report.failed.length > 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof NotionError || err instanceof WeekApiError) {
      console.error(err.message);
      return 1;
    }
    throw err;
  }
}

process.exitCode = await main();

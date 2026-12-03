import { isPastDate } from "@week/core";
import {
  type ImportItem,
  MappingError,
  mapPage,
  type NotionPage,
  notionIdFromNotes,
  notionMarker,
} from "./mapping";
import type { WeekClient } from "./week-client";

export interface ImportReport {
  dryRun: boolean;
  /** Items created (or, in a dry run, that would be created). */
  imported: ImportItem[];
  /** Items already in Week from an earlier run. */
  skipped: ImportItem[];
  /** Pages that could not be mapped or imported, with the reason. */
  failed: { notionId: string; reason: string }[];
  /** Non-fatal notes, for example a past weekday left in the backlog. */
  warnings: string[];
}

export interface ImportOptions {
  pages: NotionPage[];
  client: WeekClient;
  /** Today in Europe/Madrid (`YYYY-MM-DD`). */
  today: string;
  dryRun: boolean;
}

export async function runImport(options: ImportOptions): Promise<ImportReport> {
  const { pages, client, today, dryRun } = options;
  const report: ImportReport = { dryRun, imported: [], skipped: [], failed: [], warnings: [] };

  const known = new Set<string>();
  for (const task of await client.listTasks()) {
    const id = notionIdFromNotes(task.notes);
    if (id) known.add(id);
  }

  for (const page of pages) {
    let item: ImportItem;
    try {
      item = mapPage(page, today);
    } catch (err) {
      if (!(err instanceof MappingError)) throw err;
      report.failed.push({ notionId: page.id, reason: err.message });
      continue;
    }
    if (known.has(item.notionId)) {
      report.skipped.push(item);
      continue;
    }
    if (!dryRun) {
      const task = await client.addTask({ title: item.title, notes: notionMarker(item.notionId) });
      if (item.quadrant) await client.setQuadrant(task.id, item.quadrant);
      if (item.plannedDate) {
        // The API refuses past days, so an earlier weekday of this week stays in the backlog.
        if (isPastDate(item.plannedDate, today)) {
          report.warnings.push(
            `"${item.title}": ${item.plannedDate} is already past, left in the backlog`,
          );
        } else {
          await client.plan(task.id, item.plannedDate);
        }
      }
      if (item.status !== "todo") await client.setStatus(task.id, item.status);
    }
    known.add(item.notionId);
    report.imported.push(item);
  }
  return report;
}

export function formatReport(report: ImportReport): string {
  const lines: string[] = [];
  const verb = report.dryRun ? "Would import" : "Imported";
  for (const item of report.imported) {
    lines.push(
      `${verb}: ${item.title} [${item.quadrant ?? "default quadrant"}, ${item.plannedDate ?? "backlog"}, ${item.status}]`,
    );
  }
  for (const item of report.skipped) lines.push(`Already imported: ${item.title}`);
  for (const w of report.warnings) lines.push(`Warning: ${w}`);
  for (const f of report.failed) lines.push(`Failed: page ${f.notionId}: ${f.reason}`);
  lines.push(
    `${report.dryRun ? "Dry run: " : ""}${report.imported.length} ${report.dryRun ? "to import" : "imported"}, ${report.skipped.length} already imported, ${report.failed.length} failed.`,
  );
  return lines.join("\n");
}

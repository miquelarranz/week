import { addDays, weekOf } from "@week/core";
import { type Quadrant, type TaskStatus, TITLE_MAX_LENGTH } from "@week/shared";

/** One Notion page, mapped to the Week model. */
export interface ImportItem {
  notionId: string;
  title: string;
  /** `undefined` when Notion has no quadrant: the API default stays. */
  quadrant: Quadrant | undefined;
  /** `null` is the backlog. */
  plannedDate: string | null;
  status: TaskStatus;
}

export class MappingError extends Error {}

const QUADRANTS: Record<string, Quadrant> = {
  do: "do",
  schedule: "schedule",
  delegate: "delegate",
  eliminate: "eliminate",
};

const STATUSES: Record<string, TaskStatus> = {
  "to do": "todo",
  "in progress": "in_progress",
  done: "done",
};

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** The marker stored in a task's notes so a re-run can recognise it. */
export function notionMarker(notionId: string): string {
  return `Imported from Notion (page ${notionId})`;
}

/** The Notion page id in a task's notes, if it was imported. */
export function notionIdFromNotes(notes: string): string | undefined {
  return /Imported from Notion \(page ([\w-]+)\)/.exec(notes)?.[1];
}

/** A weekday name becomes its date in the week that contains `today`. */
export function weekdayToDate(name: string, today: string): string {
  const index = WEEKDAYS.indexOf(name.trim().toLowerCase());
  const monday = weekOf(today)[0];
  if (index < 0 || monday === undefined) {
    throw new MappingError(`unknown planned day "${name}"`);
  }
  return addDays(monday, index);
}

interface NotionProperty {
  title?: { plain_text?: string }[];
  select?: { name?: string } | null;
  status?: { name?: string } | null;
}

export interface NotionPage {
  id: string;
  properties?: Record<string, NotionProperty | undefined>;
}

function choice(prop: NotionProperty | undefined): string | undefined {
  const name = (prop?.select ?? prop?.status)?.name?.trim();
  return name ? name : undefined;
}

export function mapPage(page: NotionPage, today: string): ImportItem {
  const props = page.properties ?? {};
  const title = (props.Task?.title ?? [])
    .map((part) => part.plain_text ?? "")
    .join("")
    .trim();
  if (!title) throw new MappingError("the page has no Task title");
  if (title.length > TITLE_MAX_LENGTH) {
    throw new MappingError(`title is longer than ${TITLE_MAX_LENGTH} characters`);
  }

  const quadrantName = choice(props.Quadrant);
  let quadrant: Quadrant | undefined;
  if (quadrantName !== undefined) {
    quadrant = QUADRANTS[quadrantName.toLowerCase()];
    if (!quadrant) throw new MappingError(`unknown quadrant "${quadrantName}"`);
  }

  const statusName = choice(props.Status);
  let status: TaskStatus = "todo";
  if (statusName !== undefined) {
    const mapped = STATUSES[statusName.toLowerCase()];
    if (!mapped) throw new MappingError(`unknown status "${statusName}"`);
    status = mapped;
  }

  const day = choice(props["Planned day"]);
  const plannedDate = day === undefined ? null : weekdayToDate(day, today);

  return { notionId: page.id, title, quadrant, plannedDate, status };
}

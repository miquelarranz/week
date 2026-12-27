export * from "./metrics";
export * from "./order";
export * from "./week";

export function isBacklog(plannedDay: string | null): boolean {
  return plannedDay === null;
}

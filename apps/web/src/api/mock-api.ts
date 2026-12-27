import { addDays, DEFAULT_TIMEZONE, todayIn, weeklyMetrics } from "@week/core";
import {
  type AccessToken,
  createAccessTokenInputSchema,
  createSpaceInputSchema,
  DEFAULT_THEME,
  MAX_LIVE_SPACES,
  type Quadrant,
  type Space,
  supportedTimezones,
  type Task,
  type TaskStatus,
  type Theme,
  themeSchema,
  type UpdateTaskInput,
  updateSpaceInputSchema,
} from "@week/shared";
import { applyReorder } from "../features/order/use-reorder";
import { ApiError, type WeekApi } from "./client";

/** The build test greps for this address to prove no mock code ships. */
const MOCK_EMAIL = "preview@example.com";
const MOCK_USER_ID = "00000000-0000-7000-8000-000000000001";

type Seed = Pick<Task, "title" | "notes" | "quadrant" | "status"> & {
  dayOffset: number | null;
  /** Days ago the task was archived; absent for a live task. */
  archivedDaysAgo?: number;
};

// Harmless sample data: the repository and the preview URLs are public.
const SEED: Seed[] = [
  {
    title: "Write the weekly report",
    notes: "Use **last week** as a template.",
    quadrant: "do",
    status: "todo",
    dayOffset: 0,
  },
  {
    title: "Book a dentist appointment",
    notes: "",
    quadrant: "schedule",
    status: "todo",
    dayOffset: 1,
  },
  {
    title: "Reply to the landlord",
    notes: "",
    quadrant: "do",
    status: "in_progress",
    dayOffset: 0,
  },
  {
    title: "Plan the summer trip",
    notes: "- flights\n- hotel",
    quadrant: "schedule",
    status: "todo",
    dayOffset: 3,
  },
  { title: "Water the plants", notes: "", quadrant: "delegate", status: "todo", dayOffset: 2 },
  {
    title: "Read a book chapter",
    notes: "",
    quadrant: "schedule",
    status: "todo",
    dayOffset: null,
  },
  { title: "Clean the inbox", notes: "", quadrant: "eliminate", status: "todo", dayOffset: null },
  { title: "Back up the photos", notes: "", quadrant: "schedule", status: "todo", dayOffset: null },
  { title: "Pay the electricity bill", notes: "", quadrant: "do", status: "done", dayOffset: null },
  {
    title: "Renew the passport",
    notes: "",
    quadrant: "schedule",
    status: "done",
    dayOffset: null,
    archivedDaysAgo: 3,
  },
  {
    title: "Send the tax forms",
    notes: "",
    quadrant: "do",
    status: "done",
    dayOffset: null,
    archivedDaysAgo: 9,
  },
];

const PERSONAL_ID = "01900000-0000-7000-8000-0000000000e1";
const WORK_ID = "01900000-0000-7000-8000-0000000000e2";
/** Seed titles that live in Work; the rest are Personal. */
const WORK_TITLES = new Set(["Write the weekly report", "Clean the inbox", "Send the tax forms"]);

/** An in-memory API for previews. State lives in the closure, so a page reload resets it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createMockApi(now: () => Date = () => new Date()): WeekApi {
  return withOfflineSimulation(createMockApiInner(now));
}

/**
 * Previews have no network to cut, so the browser's offline switch (DevTools, airplane mode)
 * is honoured here: every call except the session check fails like an unreachable server.
 */
function withOfflineSimulation(api: WeekApi): WeekApi {
  const wrapped = { ...api };
  for (const name of Object.keys(api) as (keyof WeekApi)[]) {
    if (name === "session") continue;
    const call = api[name] as (...args: unknown[]) => Promise<unknown>;
    (wrapped as Record<string, unknown>)[name] = (...args: unknown[]) => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return Promise.reject(new ApiError(0, "you're offline"));
      }
      return call(...args);
    };
  }
  return wrapped;
}

function createMockApiInner(now: () => Date): WeekApi {
  let timezone = DEFAULT_TIMEZONE;
  let theme: Theme = DEFAULT_THEME;
  const today = todayIn(now(), timezone);
  let signedIn = true;
  let counter = 0;
  const stamp = () => now().toISOString();
  const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

  // Idempotency-Key -> the task it created and the title it was sent with.
  const idempotent = new Map<string, { title: string; id: string }>();
  let tasks: Task[] = SEED.map((seed, index) => ({
    id: newId(),
    title: seed.title,
    notes: seed.notes,
    quadrant: seed.quadrant,
    status: seed.status,
    plannedDate: seed.dayOffset === null ? null : addDays(today, seed.dayOffset),
    position: index,
    createdAt: stamp(),
    updatedAt: stamp(),
    spaceId: WORK_TITLES.has(seed.title) ? WORK_ID : PERSONAL_ID,
    archivedAt:
      seed.archivedDaysAgo === undefined
        ? null
        : new Date(now().getTime() - seed.archivedDaysAgo * 86_400_000).toISOString(),
  }));

  // Task id -> when it last became done (the API keeps this; a Task does not carry it).
  const completedAt = new Map(
    tasks.filter((t) => t.status === "done").map((t) => [t.id, t.archivedAt ?? stamp()]),
  );

  let spaces: Space[] = [
    { name: "Personal", emoji: null, accent: "#6c5ce7", id: PERSONAL_ID },
    { name: "Work", emoji: null, accent: null, id: WORK_ID },
  ].map((space, position) => ({
    ...space,
    position: position + 1,
    archivedAt: null,
    createdAt: stamp(),
  }));

  let tokens: AccessToken[] = [
    {
      id: newId(),
      name: "laptop (MCP)",
      scope: "full",
      createdAt: stamp(),
      revokedAt: null,
      lastUsedAt: null,
    },
  ];

  let defaultSpace: string | null = PERSONAL_ID;
  const liveSpaces = () => spaces.filter((x) => x.archivedAt === null);
  const findSpace = (id: string): Space => {
    const space = liveSpaces().find((x) => x.id === id);
    if (!space) throw new ApiError(404, "space not found");
    return space;
  };
  const saveSpace = (id: string, patch: Partial<Space>): Space => {
    const next = { ...findSpace(id), ...patch };
    spaces = spaces.map((x) => (x.id === id ? next : x));
    return { ...next };
  };
  const checkName = (name: string, except?: string) => {
    if (spaces.some((x) => x.id !== except && x.name.toLowerCase() === name.toLowerCase())) {
      throw new ApiError(409, "a space with that name already exists");
    }
  };

  const find = (id: string): Task => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new ApiError(404, "task not found");
    return task;
  };
  const save = (id: string, patch: Partial<Task>): Task => {
    const next = { ...find(id), ...patch, updatedAt: stamp() };
    tasks = tasks.map((t) => (t.id === id ? next : t));
    return { ...next };
  };

  return {
    session: async () =>
      signedIn ? { id: MOCK_USER_ID, email: MOCK_EMAIL, name: "preview", timezone, theme } : null,
    setTimezone: async (zone) => {
      if (!supportedTimezones().includes(zone)) throw new ApiError(400, "not a supported timezone");
      timezone = zone;
      return timezone;
    },
    setTheme: async (next) => {
      if (!themeSchema.safeParse(next).success) throw new ApiError(400, "not a supported theme");
      theme = next;
      return theme;
    },
    defaultSpaceId: async () => defaultSpace,
    setDefaultSpace: async (id) => {
      defaultSpace = findSpace(id).id;
      return defaultSpace;
    },
    listSpaces: async () =>
      liveSpaces()
        .sort((a, b) => a.position - b.position)
        .map((x) => ({ ...x })),
    createSpace: async (input) => {
      const parsed = createSpaceInputSchema.safeParse(input);
      if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "invalid");
      if (liveSpaces().length >= MAX_LIVE_SPACES) {
        throw new ApiError(409, `you can have at most ${MAX_LIVE_SPACES} spaces`);
      }
      checkName(parsed.data.name);
      const space: Space = {
        id: newId(),
        ...parsed.data,
        position: Math.max(-1, ...spaces.map((x) => x.position)) + 1,
        archivedAt: null,
        createdAt: stamp(),
      };
      spaces = [...spaces, space];
      return { ...space };
    },
    updateSpace: async (id, input) => {
      const parsed = updateSpaceInputSchema.safeParse(input);
      if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "invalid");
      findSpace(id);
      if (parsed.data.name !== undefined) checkName(parsed.data.name, id);
      const patch = Object.fromEntries(
        Object.entries(parsed.data).filter(([, value]) => value !== undefined),
      );
      return saveSpace(id, patch);
    },
    archiveSpace: async (id, moveTo) => {
      findSpace(id);
      if (liveSpaces().length === 1) throw new ApiError(409, "the last space cannot be archived");
      const live = tasks.filter((t) => t.spaceId === id && t.archivedAt === null);
      if (live.length > 0) {
        if (moveTo === undefined) throw new ApiError(409, "the space has live tasks");
        if (moveTo === id) throw new ApiError(404, "target space not found");
        findSpace(moveTo);
        tasks = tasks.map((t) => (t.spaceId === id ? { ...t, spaceId: moveTo } : t));
      }
      const archived = saveSpace(id, { archivedAt: stamp() });
      if (defaultSpace === id) defaultSpace = liveSpaces()[0]?.id ?? null;
      return archived;
    },
    logout: async () => {
      signedIn = false;
    },
    listTasks: async () => tasks.filter((t) => t.archivedAt === null).map((t) => ({ ...t })),
    listArchived: async () =>
      tasks
        .filter((t) => t.archivedAt !== null)
        .sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""))
        .map((t) => ({ ...t })),
    restoreTask: async (id) => {
      if (find(id).archivedAt === null) throw new ApiError(409, "task is not archived");
      return save(id, { archivedAt: null, status: "done" });
    },
    setTaskSpace: async (id, spaceId) => {
      if (!spaces.some((s) => s.id === spaceId)) throw new ApiError(404, "space not found");
      return save(id, { spaceId });
    },
    createTask: async ({ title, spaceId, plannedDate }, options) => {
      if (spaceId !== undefined && !spaces.some((s) => s.id === spaceId)) {
        throw new ApiError(404, "space not found");
      }
      const trimmed = title.trim();
      if (!trimmed) throw new ApiError(400, "title must not be empty");
      const key = options?.idempotencyKey;
      if (key !== undefined && !UUID.test(key)) throw new ApiError(400, "invalid Idempotency-Key");
      const seen = key === undefined ? undefined : idempotent.get(key);
      const current = seen && tasks.find((t) => t.id === seen.id);
      // Like the API: a deleted task frees its key.
      if (seen && current) {
        if (seen.title !== trimmed) throw new ApiError(422, "Idempotency-Key reused");
        return { ...current };
      }
      const task: Task = {
        id: newId(),
        title: trimmed,
        notes: "",
        quadrant: "do",
        status: "todo",
        plannedDate: plannedDate ?? null,
        position: tasks.length,
        createdAt: stamp(),
        updatedAt: stamp(),
        spaceId: spaceId ?? PERSONAL_ID,
        archivedAt: null,
      };
      tasks = [...tasks, task];
      if (key !== undefined) idempotent.set(key, { title: trimmed, id: task.id });
      return { ...task };
    },
    updateTask: async (id, input: UpdateTaskInput) => {
      const patch: Partial<Task> = {};
      if (input.title !== undefined) {
        if (!input.title.trim()) throw new ApiError(400, "title must not be empty");
        patch.title = input.title.trim();
      }
      if (input.notes !== undefined) patch.notes = input.notes;
      return save(id, patch);
    },
    setTaskStatus: async (id, status: TaskStatus, expectedStatus?: TaskStatus) => {
      if (expectedStatus !== undefined && find(id).status !== expectedStatus) {
        throw new ApiError(409, "the task changed, reload and try again");
      }
      if (status !== "done") completedAt.delete(id);
      else if (find(id).status !== "done") completedAt.set(id, stamp());
      return save(id, { status });
    },
    setPlannedDate: async (id, plannedDate) => save(id, { plannedDate }),
    setQuadrant: async (id, quadrant: Quadrant) => save(id, { quadrant }),
    deleteTask: async (id) => {
      find(id);
      tasks = tasks.filter((t) => t.id !== id);
    },
    // The preview never rolls over: nothing moved, nothing to dismiss.
    rolloverNotice: async () => 0,
    dismissRolloverNotice: async () => undefined,
    // The preview never rolls over, so nothing counts as planned and then moved out.
    metrics: async (spaceId) =>
      weeklyMetrics({
        tasks: tasks
          .filter((t) => spaceId === undefined || t.spaceId === spaceId)
          .map((t) => ({ ...t, completedAt: completedAt.get(t.id) ?? null })),
        rolledOver: [],
        now: now(),
        timeZone: timezone,
      }),
    listTokens: async () => tokens.filter((t) => t.revokedAt === null).map((t) => ({ ...t })),
    createToken: async (input) => {
      const parsed = createAccessTokenInputSchema.safeParse(input);
      if (!parsed.success) throw new ApiError(400, "invalid token name or scope");
      const record: AccessToken = {
        id: newId(),
        name: parsed.data.name,
        scope: parsed.data.scope,
        createdAt: stamp(),
        revokedAt: null,
        lastUsedAt: null,
      };
      tokens = [record, ...tokens];
      // Not a real credential: previews have no server behind them.
      return { ...record, token: `wk_preview_${record.id}` };
    },
    revokeToken: async (id) => {
      if (!tokens.some((t) => t.id === id && t.revokedAt === null)) {
        throw new ApiError(404, "no such token");
      }
      tokens = tokens.map((t) => (t.id === id ? { ...t, revokedAt: stamp() } : t));
    },
    reorderTask: async (id, previousId, nextId) => {
      find(id);
      if (id === previousId || id === nextId) {
        throw new ApiError(422, "a task cannot be placed next to itself");
      }
      const previous = previousId === null ? null : tasks.find((t) => t.id === previousId);
      const next = nextId === null ? null : tasks.find((t) => t.id === nextId);
      if (
        previous === undefined ||
        next === undefined ||
        (previous && next && previous.position >= next.position)
      ) {
        throw new ApiError(409, "the column changed, reload and try again");
      }
      tasks = applyReorder(tasks, { id, previousId, nextId });
      return { ...find(id) };
    },
  };
}

import { useQuery } from "@tanstack/react-query";
import { MAX_LIVE_SPACES, SPACE_NAME_MAX_LENGTH, type Space } from "@week/shared";
import { useState } from "react";
import { useApi } from "../../api/context";
import { Button } from "../../components/ui/button";
import { TASKS_KEY } from "../tasks/keys";
import { AccentField, customAccentProblem, normalizeAccent } from "./accent-field";
import {
  useArchiveSpace,
  useCreateSpace,
  useDefaultSpaceId,
  useSetDefaultSpace,
  useSpaces,
  useSwapSpaces,
  useUpdateSpace,
} from "./use-spaces";

const FIELD =
  "h-9 coarse:h-11 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent";
const LABEL = "text-xs font-medium text-muted";

/** Live tasks per space, from the task list. Null while it is unknown (loading or failed). */
function useTaskCounts(): Map<string, number> | null {
  const api = useApi();
  const { data } = useQuery({ queryKey: TASKS_KEY, queryFn: () => api.listTasks() });
  if (!data) return null;
  const counts = new Map<string, number>();
  for (const task of data) counts.set(task.spaceId, (counts.get(task.spaceId) ?? 0) + 1);
  return counts;
}

function Dot({ accent }: { accent: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="size-3 shrink-0 rounded-full border border-border"
      style={{ background: accent ?? "var(--accent)" }}
    />
  );
}

/** Settings: the user's spaces (create, rename, emoji, accent, order, archive) and the default one. */
export function SpacesSection() {
  const spaces = useSpaces();
  const defaultId = useDefaultSpaceId();
  const setDefault = useSetDefaultSpace();
  const swap = useSwapSpaces();
  const counts = useTaskCounts();
  const [editing, setEditing] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);
  const list = spaces.data ?? [];
  const full = list.length >= MAX_LIVE_SPACES;

  return (
    <section aria-labelledby="spaces-heading" className="mt-4 flex flex-col gap-3">
      <h2 id="spaces-heading" className="text-2xl">
        Spaces
      </h2>
      <p className="text-sm text-muted">
        A space groups tasks, like Personal and Work. You can have up to {MAX_LIVE_SPACES}.
      </p>
      {spaces.isPending && <p className="text-sm text-muted">Loading spaces…</p>}
      {spaces.isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-danger">
          <p>Could not load your spaces: {spaces.error.message}</p>
          <Button variant="outline" onClick={() => spaces.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {spaces.isSuccess && (
        <>
          <label className="flex flex-col gap-1 text-sm">
            <span className={LABEL}>Default space</span>
            <select
              value={defaultId.data ?? ""}
              disabled={setDefault.isPending || defaultId.isPending}
              onChange={(event) => setDefault.mutate(event.target.value)}
              className={FIELD}
            >
              {defaultId.data == null && <option value="">None</option>}
              {list.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.emoji ? `${space.emoji} ` : ""}
                  {space.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-muted">
            New tasks and captures go here unless you pick another.
          </p>
          {(setDefault.isError || defaultId.isError) && (
            <p role="alert" className="text-sm text-danger">
              Could not {setDefault.isError ? "save" : "load"} the default space:{" "}
              {(setDefault.error ?? defaultId.error)?.message}.
            </p>
          )}
          {swap.isError && (
            <p role="alert" className="text-sm text-danger">
              Could not reorder the spaces: {swap.error.message}
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {list.map((space, index) => (
              <li
                key={space.id}
                className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-surface p-2"
              >
                {editing === space.id ? (
                  <EditSpace space={space} onDone={() => setEditing(null)} />
                ) : (
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Dot accent={space.accent} />
                    <span className="min-w-0 flex-1 wrap-anywhere text-sm font-medium">
                      {space.emoji ? `${space.emoji} ` : ""}
                      {space.name}
                      {space.id === defaultId.data && (
                        <span className="ml-2 text-xs font-normal text-muted">Default</span>
                      )}
                    </span>
                    <Button
                      variant="outline"
                      aria-label={`Move ${space.name} up`}
                      disabled={index === 0 || swap.isPending}
                      onClick={() => {
                        const other = list[index - 1];
                        if (other) swap.mutate({ a: space, b: other });
                      }}
                    >
                      Up
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Move ${space.name} down`}
                      disabled={index === list.length - 1 || swap.isPending}
                      onClick={() => {
                        const other = list[index + 1];
                        if (other) swap.mutate({ a: space, b: other });
                      }}
                    >
                      Down
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Edit ${space.name}`}
                      onClick={() => setEditing(space.id)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Archive ${space.name}`}
                      disabled={list.length === 1}
                      title={list.length === 1 ? "The last space cannot be archived" : undefined}
                      onClick={() => setArchiving(space.id)}
                    >
                      Archive
                    </Button>
                  </div>
                )}
                {archiving === space.id && (
                  <ArchivePanel
                    space={space}
                    others={list.filter((other) => other.id !== space.id)}
                    taskCount={counts ? (counts.get(space.id) ?? 0) : null}
                    isDefault={space.id === defaultId.data}
                    onDone={() => setArchiving(null)}
                  />
                )}
              </li>
            ))}
          </ul>
          {full ? (
            <p role="status" className="text-sm text-muted">
              You have {MAX_LIVE_SPACES} spaces, the most allowed. Archive one to add another.
            </p>
          ) : (
            <NewSpace />
          )}
        </>
      )}
    </section>
  );
}

function NewSpace() {
  const create = useCreateSpace();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [accent, setAccent] = useState("");
  const problem = customAccentProblem(accent);
  const empty = name.trim() === "";
  return (
    <form
      className="flex min-w-0 flex-col gap-2 rounded-md border border-border p-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (empty || problem) return;
        create.mutate(
          { name, emoji: emoji.trim() || null, accent: normalizeAccent(accent) },
          {
            onSuccess: () => {
              setName("");
              setEmoji("");
              setAccent("");
            },
          },
        );
      }}
    >
      <h3 className="text-lg">New space</h3>
      <SpaceFields name={name} emoji={emoji} onName={setName} onEmoji={setEmoji} />
      <AccentField value={accent} onChange={setAccent} />
      <div>
        <Button type="submit" disabled={empty || problem !== null || create.isPending}>
          Add space
        </Button>
      </div>
      {create.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not add the space: {create.error.message}
        </p>
      )}
    </form>
  );
}

function SpaceFields(props: {
  name: string;
  emoji: string;
  onName: (value: string) => void;
  onEmoji: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap gap-2">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span className={LABEL}>Name</span>
        <input
          value={props.name}
          maxLength={SPACE_NAME_MAX_LENGTH}
          onChange={(event) => props.onName(event.target.value)}
          className={FIELD}
        />
      </label>
      <label className="flex w-20 flex-col gap-1 text-sm">
        <span className={LABEL}>Emoji</span>
        <input
          value={props.emoji}
          maxLength={16}
          onChange={(event) => props.onEmoji(event.target.value)}
          className={FIELD}
        />
      </label>
    </div>
  );
}

function EditSpace({ space, onDone }: { space: Space; onDone: () => void }) {
  const update = useUpdateSpace();
  const [name, setName] = useState(space.name);
  const [emoji, setEmoji] = useState(space.emoji ?? "");
  const [accent, setAccent] = useState(space.accent ?? "");
  const problem = customAccentProblem(accent);
  const empty = name.trim() === "";
  return (
    <form
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (empty || problem) return;
        update.mutate(
          {
            id: space.id,
            input: { name, emoji: emoji.trim() || null, accent: normalizeAccent(accent) },
          },
          { onSuccess: onDone },
        );
      }}
    >
      <SpaceFields name={name} emoji={emoji} onName={setName} onEmoji={setEmoji} />
      <AccentField value={accent} onChange={setAccent} />
      <div className="flex gap-2">
        <Button type="submit" disabled={empty || problem !== null || update.isPending}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {update.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not save the space: {update.error.message}
        </p>
      )}
    </form>
  );
}

/** Inline confirmation: where the live tasks go, and the new default when this one is the default. */
function ArchivePanel(props: {
  space: Space;
  others: Space[];
  taskCount: number | null;
  isDefault: boolean;
  onDone: () => void;
}) {
  const archive = useArchiveSpace();
  const first = props.others[0]?.id ?? "";
  const [moveTo, setMoveTo] = useState(first);
  const [newDefault, setNewDefault] = useState(first);
  const hasTasks = props.taskCount === null || props.taskCount > 0;
  const options = props.others.map((other) => (
    <option key={other.id} value={other.id}>
      {other.emoji ? `${other.emoji} ` : ""}
      {other.name}
    </option>
  ));
  return (
    <form
      className="flex min-w-0 flex-col gap-2 border-t border-border-subtle pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        archive.mutate(
          {
            id: props.space.id,
            moveTo: hasTasks ? moveTo : undefined,
            newDefault: props.isDefault ? newDefault : undefined,
          },
          { onSuccess: props.onDone },
        );
      }}
    >
      <p className="text-sm">
        Archive <b>{props.space.name}</b>?{" "}
        {props.taskCount === 0
          ? "It has no tasks."
          : props.taskCount === null
            ? "Its tasks move to another space."
            : `Its ${props.taskCount} task${props.taskCount === 1 ? "" : "s"} move to another space.`}
      </p>
      {hasTasks && (
        <label className="flex flex-col gap-1 text-sm">
          <span className={LABEL}>Move tasks to</span>
          <select
            value={moveTo}
            onChange={(event) => setMoveTo(event.target.value)}
            className={FIELD}
          >
            {options}
          </select>
        </label>
      )}
      {props.isDefault && (
        <label className="flex flex-col gap-1 text-sm">
          <span className={LABEL}>New default space</span>
          <select
            value={newDefault}
            onChange={(event) => setNewDefault(event.target.value)}
            className={FIELD}
          >
            {options}
          </select>
        </label>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={archive.isPending}>
          Archive space
        </Button>
        <Button type="button" variant="outline" onClick={props.onDone}>
          Cancel
        </Button>
      </div>
      {archive.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not archive the space: {archive.error.message}
        </p>
      )}
    </form>
  );
}

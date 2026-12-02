import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAddTask } from "./use-tasks";

export function QuickAdd() {
  const [title, setTitle] = useState("");
  const add = useAddTask();

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = title.trim();
    if (!value) return;
    setTitle("");
    // Give the text back if the add fails, so nothing typed is lost.
    add.mutate(value, { onError: () => setTitle((current) => current || value) });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <label htmlFor="quick-add" className="font-mono text-xs tracking-widest text-muted uppercase">
        New task
      </label>
      <div className="flex gap-2">
        <input
          id="quick-add"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What needs doing?"
          maxLength={200}
          autoComplete="off"
          className="h-10 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-accent"
        />
        <Button type="submit" disabled={!title.trim()}>
          Add
        </Button>
      </div>
      {add.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not add the task: {add.error.message}
        </p>
      )}
    </form>
  );
}

import { useQueryClient } from "@tanstack/react-query";
import {
  type AccessToken,
  type CreatedAccessToken,
  TOKEN_NAME_MAX_LENGTH,
  type TokenScope,
} from "@week/shared";
import { useState } from "react";
import { useApi } from "../../api/context";
import { Button } from "../../components/ui/button";
import { TOKENS_KEY, useRevokeToken, useTokens } from "./use-tokens";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const SECRET_PLACEHOLDER = "<YOUR_TOKEN>";

const FIELD =
  "h-9 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent";
const LABEL = "font-mono text-xs tracking-widest text-muted uppercase";

/** Account: the user's own access tokens, for the MCP server, scripts and the Android widget. */
export function TokensSection() {
  const tokens = useTokens();
  return (
    <section aria-labelledby="account-heading" className="mt-4 flex flex-col gap-3">
      <h2 id="account-heading" className="text-2xl">
        Account
      </h2>
      <h3 className="text-lg">Access tokens</h3>
      <p className="text-sm text-muted">
        A token lets a tool act as you without signing in. A <b>capture</b> token can only add tasks
        to the backlog; a <b>full</b> token can do everything you can.
      </p>
      <NewToken />
      {tokens.isPending && <p className="text-sm text-muted">Loading tokens…</p>}
      {tokens.isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-danger">
          <p>Could not load your tokens: {tokens.error.message}</p>
          <Button variant="outline" onClick={() => tokens.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {tokens.isSuccess &&
        (tokens.data.length === 0 ? (
          <p className="text-sm text-muted">No tokens yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {tokens.data.map((token) => (
              <TokenRow key={token.id} token={token} />
            ))}
          </ul>
        ))}
    </section>
  );
}

function TokenRow({ token }: { token: AccessToken }) {
  const [confirming, setConfirming] = useState(false);
  const revoke = useRevokeToken();
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {token.name} <span className="font-mono text-xs text-muted">{token.scope}</span>
        </span>
        {!confirming && (
          <Button
            variant="outline"
            aria-label={`Revoke ${token.name}`}
            onClick={() => {
              revoke.reset();
              setConfirming(true);
            }}
          >
            Revoke
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Created {dateFormat.format(new Date(token.createdAt))} · Last used{" "}
        {token.lastUsedAt ? dateTimeFormat.format(new Date(token.lastUsedAt)) : "never"}
      </p>
      {confirming && (
        <fieldset
          aria-label={`Confirm revoking ${token.name}`}
          className="flex min-w-0 flex-col gap-2"
        >
          <p>Revoke "{token.name}"? Anything using it stops working at once.</p>
          <div className="flex gap-2">
            <Button
              disabled={revoke.isPending}
              onClick={() => revoke.mutate(token.id, { onSuccess: () => setConfirming(false) })}
            >
              Yes, revoke
            </Button>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </fieldset>
      )}
      {revoke.isError && (
        <p role="alert" className="text-danger">
          Could not revoke the token: {revoke.error.message}
        </p>
      )}
    </li>
  );
}

/**
 * The create form and, after a successful create, the one-time secret. The secret lives only in
 * this component's state: it is not in the query cache or in storage, and Done discards it.
 */
function NewToken() {
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<TokenScope>("full");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAccessToken | null>(null);

  const close = () => {
    setCreated(null);
    setOpen(false);
    setName("");
    setScope("full");
    setError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setError("Give the token a name.");
    if (trimmed.length > TOKEN_NAME_MAX_LENGTH) {
      return setError(`The name can be at most ${TOKEN_NAME_MAX_LENGTH} characters.`);
    }
    setPending(true);
    setError(null);
    try {
      setCreated(await api.createToken({ name: trimmed, scope }));
      queryClient.invalidateQueries({ queryKey: TOKENS_KEY });
    } catch (err) {
      setError(`Could not create the token: ${err instanceof Error ? err.message : "failed"}`);
    } finally {
      setPending(false);
    }
  };

  if (created) return <Secret token={created} onDone={close} />;
  if (!open) {
    return (
      <div>
        <Button onClick={() => setOpen(true)}>New token</Button>
      </div>
    );
  }
  return (
    <form
      onSubmit={submit}
      aria-label="New token"
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3"
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className={LABEL}>Name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Laptop MCP"
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className={LABEL}>Scope</span>
        <select
          value={scope}
          onChange={(event) => setScope(event.target.value as TokenScope)}
          className={FIELD}
        >
          <option value="full">full: everything you can do</option>
          <option value="capture">capture: only add tasks</option>
        </select>
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          Create token
        </Button>
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Secret({ token, onDone }: { token: CreatedAccessToken; onDone: () => void }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token.token);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };
  const origin = window.location.origin;
  return (
    <section
      aria-label="Your new token"
      className="flex flex-col gap-3 rounded-md border border-accent bg-surface p-3 text-sm"
    >
      <p role="alert" className="font-medium">
        Copy "{token.name}" now. It is shown only once and cannot be shown again.
      </p>
      <code className="rounded-md bg-background p-2 font-mono text-xs break-all">
        {token.token}
      </code>
      <div className="flex items-center gap-2">
        <Button onClick={copy}>Copy token</Button>
        {copyState === "copied" && <span role="status">Copied.</span>}
        {copyState === "failed" && (
          <span role="status" className="text-danger">
            Could not copy. Select the token above and copy it by hand.
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <span className={LABEL}>Claude Code (MCP)</span>
        <pre className="overflow-x-auto rounded-md bg-background p-2 font-mono text-xs">
          {`claude mcp add --transport http week ${origin}/mcp \\\n  --header "Authorization: Bearer ${SECRET_PLACEHOLDER}"`}
        </pre>
      </div>
      <div className="flex flex-col gap-1">
        <span className={LABEL}>Android widget (HTTP Shortcuts)</span>
        <pre className="overflow-x-auto rounded-md bg-background p-2 font-mono text-xs">
          {`POST ${origin}/api/tasks\nAuthorization: Bearer ${SECRET_PLACEHOLDER}\nContent-Type: application/json\n\n{"title": "buy milk"}`}
        </pre>
        <p className="text-xs text-muted">Use a capture token for the widget.</p>
      </div>
      <p className="text-xs text-muted">Replace {SECRET_PLACEHOLDER} with the token above.</p>
      <div>
        <Button variant="outline" onClick={onDone}>
          Done
        </Button>
      </div>
    </section>
  );
}

import { BottomSheet } from "@/components/bottom-sheet";
import { Kbd } from "@/components/ui/kbd";
import { GO_TARGETS, modKey } from "./shortcut-keys";

function Row({ label, keys }: { label: string; keys: string[] }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <dt className="text-sm text-foreground">{label}</dt>
      <dd className="m-0 flex items-center gap-1 text-xs text-muted">
        {keys.map((key, index) =>
          key === "then" ? <span key={index}>then</span> : <Kbd key={index}>{key}</Kbd>,
        )}
      </dd>
    </div>
  );
}

/** The `?` sheet: every keyboard shortcut. */
export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const mod = modKey();
  return (
    <BottomSheet label="Keyboard shortcuts" onClose={onClose}>
      <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
      <section aria-labelledby="shortcuts-go">
        <h3 id="shortcuts-go" className="mt-2 text-xs font-medium text-muted">
          Go to
        </h3>
        <dl className="m-0 divide-y divide-border-subtle">
          {GO_TARGETS.map((target) => (
            <Row
              key={target.to}
              label={target.name}
              keys={["G", "then", target.key.toUpperCase()]}
            />
          ))}
          <Row label="All spaces" keys={["G", "then", "0"]} />
          <Row label="Space 1 to 9" keys={["G", "then", "1–9"]} />
        </dl>
      </section>
      <section aria-labelledby="shortcuts-actions">
        <h3 id="shortcuts-actions" className="mt-2 text-xs font-medium text-muted">
          Actions
        </h3>
        <dl className="m-0 divide-y divide-border-subtle">
          <Row label="New task" keys={["C"]} />
          <Row label="Command palette" keys={[mod, "K"]} />
          <Row label="Keyboard shortcuts" keys={["?"]} />
          <Row label="Close a sheet" keys={["Esc"]} />
        </dl>
      </section>
    </BottomSheet>
  );
}

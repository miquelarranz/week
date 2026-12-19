import { Button } from "@/components/ui/button";

export const REQUEST_ACCESS_HREF = "mailto:hello@miquelarranz.com?subject=Week%20access%20request";

const CAPABILITIES = [
  "Week, Backlog, Triage, Matrix and Archive views",
  "Quick capture by voice or text, with an offline queue",
  "Weekly rollover of unfinished tasks",
  "Installable app with a phone layout and a dark theme",
  "Keyboard first on desktop, with a command palette",
  "REST API and an MCP server for Claude",
];

const SHOTS = [
  { src: "/landing/desktop-backlog.png", alt: "The backlog on desktop", w: 1440, h: 900 },
  { src: "/landing/desktop-matrix.png", alt: "The Eisenhower matrix on desktop", w: 1440, h: 900 },
  { src: "/landing/phone-today.png", alt: "Today on a phone", w: 390, h: 844 },
  { src: "/landing/phone-matrix.png", alt: "The matrix on a phone", w: 390, h: 844 },
];

/** The public page a signed-out visitor sees at `/`. Static; the screenshots use demo data only. */
export function Landing({ signInHref }: { signInHref: string }) {
  return (
    <section className="flex flex-col gap-8 pt-8 md:pt-12">
      <div className="flex flex-col items-start gap-3">
        <h1 className="text-4xl md:text-5xl">Week</h1>
        <p className="text-lg text-muted">
          A calm weekly planner: capture a task by voice or text, then plan it onto a day and a
          quadrant of the Eisenhower matrix.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <a href={signInHref}>Sign in</a>
          </Button>
          <Button asChild variant="outline">
            <a href={REQUEST_ACCESS_HREF}>Request access</a>
          </Button>
        </div>
        <p className="text-sm text-muted">Week is invite only. Ask for access by email.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {SHOTS.map((s) => (
          <img
            key={s.src}
            src={s.src}
            alt={s.alt}
            width={s.w}
            height={s.h}
            loading="lazy"
            className={`h-auto w-full rounded-lg border border-border ${s.w > 1000 ? "col-span-2" : ""}`}
          />
        ))}
      </div>
      <ul className="list-disc space-y-1 pl-5">
        {CAPABILITIES.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </section>
  );
}

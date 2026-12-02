import { ApiStatus } from "./components/api-status";
import { ThemeToggle } from "./components/theme-toggle";

export function App() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="flex items-center justify-between py-4">
        <span className="font-mono text-xs tracking-widest text-muted uppercase">Planner</span>
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col justify-center gap-3 pb-24">
        <h1 className="text-5xl text-foreground">Week</h1>
        <p className="text-muted">Nothing planned yet.</p>
        <ApiStatus />
      </main>
    </div>
  );
}

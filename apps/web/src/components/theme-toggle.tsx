import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/theme/use-theme";
import { Button } from "./ui/button";

/** Light / dark switch. `compact` is the small one in the desktop sidebar. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, toggle } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  const icon = compact ? "size-4" : "size-5";
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      className={compact ? "size-8 coarse:size-11" : undefined}
    >
      {theme === "dark" ? <Sun className={icon} /> : <Moon className={icon} />}
    </Button>
  );
}

import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** Expands the desktop "More" group (Matrix, Triage, Archive) when it is collapsed. */
export async function openMore() {
  const more = await screen.findByRole("button", { name: /^More/ });
  if (more.getAttribute("aria-expanded") === "false") await userEvent.click(more);
}

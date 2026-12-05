import { useNavigate } from "@tanstack/react-router";

/** Opens a task's detail view. */
export function useOpenTask() {
  const navigate = useNavigate();
  return (id: string) => void navigate({ to: "/tasks/$id", params: { id } });
}

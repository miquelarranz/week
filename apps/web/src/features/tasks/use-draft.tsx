import { createContext, type Dispatch, type SetStateAction, useContext } from "react";

type Draft = { draft: string; setDraft: Dispatch<SetStateAction<string>> };

const DraftContext = createContext<Draft | null>(null);

export const DraftProvider = DraftContext.Provider;

/**
 * The add-task text. The signed-in shell owns it, so it survives moving between views
 * (the box unmounts with its route). Without a provider the caller keeps its own state.
 */
export function useDraftContext(): Draft | null {
  return useContext(DraftContext);
}

// The store, handed to every part of the editor through React context.
import { createContext, useContext } from "react";
import type { EditorStore } from "./store";

export const StoreContext = createContext<EditorStore | null>(null);

export function useStore(): EditorStore {
  const s = useContext(StoreContext);
  if (!s) throw new Error("The editor's store is missing");
  return s;
}

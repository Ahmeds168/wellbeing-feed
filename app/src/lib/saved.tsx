import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Alert } from "react-native";
import { fetchSavedIds, setSaved } from "./api";

interface SavedState {
  isSaved: (videoId: string) => boolean;
  toggle: (videoId: string) => void;
  /** Bumps whenever the saved set changes, so lists know to reload. */
  version: number;
}

const SavedContext = createContext<SavedState>({ isSaved: () => false, toggle: () => {}, version: 0 });

/** Keeps the signed-in user's saved video ids in memory, with optimistic toggling. */
export function SavedProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    fetchSavedIds()
      .then((list) => setIds(new Set(list)))
      .catch(() => {}); // not fatal: buttons just start as "Save"
  }, []);

  const toggle = useCallback(
    (videoId: string) => {
      const next = !ids.has(videoId);
      const apply = (on: boolean) =>
        setIds((prev) => {
          const s = new Set(prev);
          if (on) s.add(videoId);
          else s.delete(videoId);
          return s;
        });

      apply(next);
      setSaved(videoId, next)
        .then(() => setVersion((v) => v + 1))
        .catch((e) => {
          apply(!next); // undo
          Alert.alert(next ? "Couldn’t save" : "Couldn’t remove", e.message);
        });
    },
    [ids],
  );

  const isSaved = useCallback((videoId: string) => ids.has(videoId), [ids]);

  return <SavedContext.Provider value={{ isSaved, toggle, version }}>{children}</SavedContext.Provider>;
}

export const useSaved = () => useContext(SavedContext);

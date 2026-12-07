import { useCallback, useEffect, useState } from "react";
import * as api from "./api";
import { useDrawnCovers } from "./pdfCovers";

/** The library as the database sees it, reloaded whenever the scanner reports changes. */
export function useLibrary() {
  const [library, setLibrary] = useState<api.Library | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      api.loadLibrary().then(
        (next) => setLibrary(next),
        (reason: unknown) => setError(String(reason)),
      ),
    [],
  );

  useEffect(() => {
    // Subscribe before the first load, so no change falls between the two.
    const subscription = api.onLibraryChanged(() => void reload());
    void subscription.then(reload, (reason: unknown) => setError(String(reason)));
    return () => void subscription.then((unlisten) => unlisten());
  }, [reload]);

  useDrawnCovers(library?.books, reload);

  /** Runs a change and reloads; resolves to whether the change worked. */
  const run = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
      await reload();
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    }
  };

  return {
    library,
    error,
    act: run,
    reload,
    addFolder: () => run(api.addFolder),
    removeFolder: (id: number) => run(() => api.removeFolder(id)),
    rescan: () => run(api.rescan),
  };
}

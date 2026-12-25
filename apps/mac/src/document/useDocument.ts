import type { Book } from "@freeloader/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { openDocument } from "./open-document.ts";

export type DocumentState =
  | { status: "empty"; problem?: string }
  | { status: "opening"; name: string }
  | { status: "open"; path: string; book: Book };

/** The file a window shows. The last file asked for wins, also when an earlier one takes longer. */
export function useDocument(initialPath: string | undefined): [DocumentState, (path: string) => void] {
  const [state, setState] = useState<DocumentState>({ status: "empty" });
  const latest = useRef(0);

  const open = useCallback(async (path: string) => {
    const request = ++latest.current;
    setState({ status: "opening", name: path.slice(path.lastIndexOf("/") + 1) });
    let next: DocumentState;
    try {
      next = { status: "open", path, book: await openDocument(path) };
    } catch (error) {
      next = { status: "empty", problem: error instanceof Error ? error.message : String(error) };
    }
    if (request === latest.current) setState(next);
  }, []);

  useEffect(() => {
    if (initialPath !== undefined) void open(initialPath);
  }, [initialPath, open]);
  return [state, open];
}

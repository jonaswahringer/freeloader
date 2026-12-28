import { ImportError } from "@freeloader/core";
import { UnsupportedFileError } from "@freeloader/reader";
import { useEffect, useRef, useState } from "react";
import { takeOpenedFile, useOpenedFile, type FileReference } from "../../modules/opened-file/index.ts";
import { importFile, pickFile } from "./import-file.ts";
import type { Library } from "./library.ts";

interface Callbacks {
  /** Another app handed over a file, whatever is on the screen right now. */
  onStart: () => void;
  onDone: (bookId: string) => void;
}

/** Adds files to the library, one at a time: those picked here and those opened from other apps. */
export function useImport(library: Library, { onStart, onDone }: Callbacks) {
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const run = async (next: () => Promise<FileReference | null> | FileReference | null) => {
    if (running.current) return;
    running.current = true;
    setMessage(undefined);
    try {
      const file = await next();
      if (!file) return;
      setBusy(true);
      const book = await importFile(file, setMessage);
      await library.add(book);
      setMessage(undefined);
      onDone(book.id);
    } catch (error) {
      const known = error instanceof ImportError || error instanceof UnsupportedFileError;
      setMessage(known ? error.message : "This file could not be read. Copy it to the Boox and try again.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const openHandedOver = () => {
    const file = running.current ? null : takeOpenedFile();
    if (!file) return;
    onStart();
    void run(() => file).then(openHandedOver);
  };

  useOpenedFile(openHandedOver);
  useEffect(openHandedOver, []);
  return { message, busy, dismiss: () => setMessage(undefined), pick: () => void run(pickFile).then(openHandedOver) };
}

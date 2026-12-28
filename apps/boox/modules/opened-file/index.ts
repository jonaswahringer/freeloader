import { NativeModule, requireNativeModule } from "expo";
import { useEffect, useEffectEvent } from "react";

export interface FileReference {
  uri: string;
  name: string;
}

type Events = { opened(): void };
declare class OpenedFileModule extends NativeModule<Events> {
  take(): FileReference | null;
}

const OpenedFile = requireNativeModule<OpenedFileModule>("OpenedFile");

/** The file the app was asked to open, once. Null when there is none. */
export const takeOpenedFile = (): FileReference | null => OpenedFile.take();

/** Calls back when another app hands over a file while this one is running. */
export function useOpenedFile(onOpened: () => void): void {
  const opened = useEffectEvent(onOpened);
  useEffect(() => {
    const subscription = OpenedFile.addListener("opened", () => opened());
    return () => subscription.remove();
  }, []);
}

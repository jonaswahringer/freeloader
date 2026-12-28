import { NativeModule, requireNativeModule } from "expo";
import { useEffect, useEffectEvent } from "react";
import type { Command, CommandId } from "../../src/shell/commands.ts";

type Events = {
  openFile(event: { windowId: number; path: string }): void;
  command(event: { windowId: number; id: CommandId }): void;
};

declare class Shell extends NativeModule<Events> {
  open(path: string): Promise<void>;
  chooseFiles(): Promise<void>;
  setDocument(windowId: number, path: string | null, title: string): Promise<void>;
  setCommands(windowId: number, commands: readonly Command[]): Promise<void>;
}

/**
 * Windows, the menu bar and the file dialog. react-native-macos has none of them:
 * it only fills a window that native code makes.
 */
export const macShell = requireNativeModule<Shell>("MacShell");

/** Calls back when a file should be shown in this window. */
export function useOpenFile(windowId: number, onOpen: (path: string) => void): void {
  const open = useEffectEvent(onOpen);
  useEffect(() => {
    const subscription = macShell.addListener("openFile", (event) => {
      if (event.windowId === windowId) open(event.path);
    });
    return () => subscription.remove();
  }, [windowId]);
}

/** Shows this window's commands in the menu bar while it is in front, and calls back when one is chosen. */
export function useMenuCommands(windowId: number, commands: readonly Command[], onCommand: (id: CommandId) => void): void {
  const run = useEffectEvent(onCommand);
  useEffect(() => {
    const subscription = macShell.addListener("command", (event) => {
      if (event.windowId === windowId) run(event.id);
    });
    return () => subscription.remove();
  }, [windowId]);
  useEffect(() => {
    void macShell.setCommands(windowId, commands);
  }, [windowId, commands]);
}

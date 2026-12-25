import { NativeModule, requireNativeModule } from "expo";
import { useEffect, useEffectEvent } from "react";
import type { Direction } from "@freeloader/reader";

type Events = { turn(event: { direction: Direction }): void };

const PageKeys = requireNativeModule<InstanceType<typeof NativeModule<Events>>>("PageKeys");

/**
 * Calls back for the page keys of the device while the screen is shown. Without
 * a screen that listens, the keys keep their usual meaning, such as volume.
 */
export function usePageKeys(onTurn: (direction: Direction) => void): void {
  const turn = useEffectEvent(onTurn);
  useEffect(() => {
    const subscription = PageKeys.addListener("turn", ({ direction }) => turn(direction));
    return () => subscription.remove();
  }, []);
}

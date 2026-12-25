import { useState } from "react";
import type { ViewProps } from "react-native";

interface DropEvent {
  nativeEvent: { dataTransfer: { files: readonly { uri: string }[] } };
}

/** Takes files dropped from Finder. react-native-macos adds these properties to every View. */
export function useFileDrop(onDrop: (paths: string[]) => void): { isOver: boolean; dropProps: ViewProps } {
  const [isOver, setOver] = useState(false);
  const dropProps = {
    draggedTypes: ["fileUrl"],
    onDragEnter: () => setOver(true),
    onDragLeave: () => setOver(false),
    onDrop: ({ nativeEvent }: DropEvent) => {
      setOver(false);
      onDrop(nativeEvent.dataTransfer.files.map(({ uri }) => decodeURIComponent(uri.replace(/^file:\/\//, ""))));
    },
  };
  return { isOver, dropProps: dropProps as ViewProps };
}

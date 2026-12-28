import { StyleSheet, View } from "react-native";
import { macShell, useOpenFile } from "../modules/mac-shell/index.ts";
import { useDocument } from "./document/useDocument.ts";
import { ReaderScreen } from "./reading/ReaderScreen.tsx";
import { useFileDrop } from "./shell/useFileDrop.ts";
import { colors } from "./ui/colors.ts";
import { StartScreen } from "./ui/StartScreen.tsx";

interface Props {
  windowId: number;
  /** The file this window was opened for. */
  path?: string;
}

/** The content of one window. Native code makes the window and says which one this is. */
export function App({ windowId, path }: Props) {
  const [document, open] = useDocument(path);
  useOpenFile(windowId, open);
  const { isOver, dropProps } = useFileDrop((paths) => paths.forEach((dropped) => void macShell.open(dropped)));

  return (
    <View style={styles.window} {...dropProps}>
      {document.status === "open"
        ? <ReaderScreen key={document.book.id} windowId={windowId} path={document.path} book={document.book} />
        : <StartScreen windowId={windowId} document={document} />}
      {isOver && <View pointerEvents="none" style={styles.over} />}
    </View>
  );
}

const styles = StyleSheet.create({
  window: { flex: 1, backgroundColor: colors.page },
  over: { ...StyleSheet.absoluteFillObject, borderWidth: 3, borderColor: colors.accent },
});

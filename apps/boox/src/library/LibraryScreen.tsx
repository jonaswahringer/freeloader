import { StyleSheet, Text, View } from "react-native";
import { Button } from "../ui/Button.tsx";
import { PagedList } from "../ui/PagedList.tsx";
import { BLACK } from "../ui/theme.ts";
import type { Library } from "./library.ts";

interface Props {
  library: Library;
  /** What an import is doing, or why something could not be opened. */
  message?: string | undefined;
  busy: boolean;
  onAdd: () => void;
  onOpen: (bookId: string) => void;
}

export function LibraryScreen({ library, message, busy, onAdd, onOpen }: Props) {
  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text allowFontScaling={false} style={styles.title}>Library</Text>
        <Button label={busy ? "Opening…" : "Open a file"} disabled={busy} onPress={onAdd} />
      </View>
      {message !== undefined && <Text allowFontScaling={false} style={styles.message}>{message}</Text>}
      <PagedList
        rows={library.list().map((b) => ({ key: b.id, title: b.title, detail: b.author ?? undefined, onPress: () => onOpen(b.id) }))}
        empty={<Text allowFontScaling={false} style={styles.message}>Open a PDF, Markdown or HTML file. The book is made on this device.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 16, borderBottomWidth: 2, borderColor: BLACK },
  title: { fontSize: 28, fontWeight: "bold", color: BLACK, fontFamily: "serif" },
  message: { fontSize: 18, lineHeight: 26, color: BLACK, paddingVertical: 16 },
});

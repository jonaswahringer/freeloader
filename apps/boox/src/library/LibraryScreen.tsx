import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "../ui/Button.tsx";
import { PagedList } from "../ui/PagedList.tsx";
import { BLACK } from "../ui/theme.ts";
import type { Library } from "./library.ts";
import { pickBook } from "./pick-book.ts";

interface Props {
  library: Library;
  /** Why the last book could not be opened. */
  problem?: string | undefined;
  onOpen: (bookId: string) => void;
}

export function LibraryScreen({ library, problem, onOpen }: Props) {
  const [message, setMessage] = useState(problem);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setMessage(undefined);
    try {
      const book = await pickBook(() => setBusy(true));
      if (!book) return;
      await library.add(book);
      onOpen(book.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "This file could not be opened.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text allowFontScaling={false} style={styles.title}>Library</Text>
        <Button label={busy ? "Opening…" : "Open a file"} disabled={busy} onPress={add} />
      </View>
      {message !== undefined && <Text allowFontScaling={false} style={styles.message}>{message}</Text>}
      <PagedList
        rows={library.list().map((b) => ({ key: b.id, title: b.title, detail: b.author ?? undefined, onPress: () => onOpen(b.id) }))}
        empty={<Text allowFontScaling={false} style={styles.message}>Open a Markdown or HTML file, or a book converted on the computer (.json).</Text>}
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

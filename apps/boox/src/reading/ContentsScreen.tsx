import type { Book } from "@freeloader/core";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "../ui/Button.tsx";
import { PagedList } from "../ui/PagedList.tsx";
import { BLACK } from "../ui/theme.ts";

interface Props {
  book: Book;
  current: number;
  onPick: (chapter: number) => void;
  onClose: () => void;
}

export function ContentsScreen({ book, current, onPick, onClose }: Props) {
  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text allowFontScaling={false} style={styles.title}>Contents</Text>
        <Button label="Back to page" onPress={onClose} />
      </View>
      <PagedList
        initialIndex={current}
        rows={book.chapters.map((chapter, i) => ({
          key: chapter.id,
          title: chapter.title,
          detail: i === current ? "You are here" : undefined,
          onPress: () => onPick(i),
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 16, borderBottomWidth: 2, borderColor: BLACK },
  title: { fontSize: 28, fontWeight: "bold", color: BLACK, fontFamily: "serif" },
});

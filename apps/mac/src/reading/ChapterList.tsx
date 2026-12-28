import type { Chapter } from "@freeloader/core";
import { FlatList, Pressable, StyleSheet, Text } from "react-native";
import { colors } from "../ui/colors.ts";

interface Props {
  chapters: readonly Chapter[];
  current: number;
  onChoose(index: number): void;
}

/** The chapters at the side. Tab reaches them one by one; Space or Return opens one. */
export function ChapterList({ chapters, current, onChoose }: Props) {
  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.content}
      data={chapters}
      keyExtractor={({ id }) => id}
      extraData={current}
      renderItem={({ item, index }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: index === current }}
          onPress={() => onChoose(index)}
          style={[styles.row, index === current && styles.selected]}
        >
          <Text numberOfLines={2} style={[styles.title, index === current && styles.titleSelected]}>{item.title}</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, width: 220, backgroundColor: colors.sidebar },
  content: { padding: 8 },
  row: { paddingVertical: 5, paddingHorizontal: 8, borderRadius: 6 },
  selected: { backgroundColor: colors.selected },
  title: { fontSize: 13, color: colors.text },
  titleSelected: { color: colors.onSelected },
});

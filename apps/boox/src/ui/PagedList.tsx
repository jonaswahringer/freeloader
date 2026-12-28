import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { usePageKeys } from "../../modules/page-keys/index.ts";
import { Button } from "./Button.tsx";
import { BLACK } from "./theme.ts";

const ROW_HEIGHT = 72;

export interface Row {
  key: string;
  title: string;
  detail?: string | undefined;
  onPress: () => void;
}

interface Props {
  rows: readonly Row[];
  /** The row to start at. */
  initialIndex?: number;
  empty?: ReactNode;
}

/** A list in pages, because scrolling smears on e-ink. */
export function PagedList({ rows, initialIndex = 0, empty }: Props) {
  const [height, setHeight] = useState(0);
  const [first, setFirst] = useState(initialIndex);
  const perPage = Math.max(1, Math.floor(height / ROW_HEIGHT));
  const pageCount = Math.max(1, Math.ceil(rows.length / perPage));
  const page = Math.min(Math.floor(first / perPage), pageCount - 1);
  const go = (target: number) => {
    if (target >= 0 && target < pageCount) setFirst(target * perPage);
  };
  usePageKeys((direction) => go(page + (direction === "forward" ? 1 : -1)));

  return (
    <View style={styles.list}>
      <View style={styles.rows} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {rows.length === 0 && empty}
        {height > 0 && rows.slice(page * perPage, (page + 1) * perPage).map((row) => (
          <Pressable key={row.key} accessibilityRole="button" onPress={row.onPress} style={styles.row}>
            <Text allowFontScaling={false} numberOfLines={1} style={styles.title}>{row.title}</Text>
            {row.detail !== undefined && <Text allowFontScaling={false} numberOfLines={1} style={styles.detail}>{row.detail}</Text>}
          </Pressable>
        ))}
      </View>
      {pageCount > 1 && (
        <View style={styles.footer}>
          <Button label="Previous" disabled={page === 0} onPress={() => go(page - 1)} />
          <Text allowFontScaling={false} style={styles.detail}>{page + 1} of {pageCount}</Text>
          <Button label="Next" disabled={page === pageCount - 1} onPress={() => go(page + 1)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  rows: { flex: 1, overflow: "hidden" },
  row: { height: ROW_HEIGHT, justifyContent: "center", borderBottomWidth: 1, borderColor: BLACK },
  title: { fontSize: 19, color: BLACK, fontFamily: "serif" },
  detail: { fontSize: 15, color: BLACK },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 12 },
});

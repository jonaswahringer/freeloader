import { StyleSheet, Text, View } from "react-native";
import { Button } from "../ui/Button.tsx";
import { BLACK, WHITE } from "../ui/theme.ts";

interface Props {
  title: string;
  canShrink: boolean;
  canGrow: boolean;
  onResize: (step: 1 | -1) => void;
  onContents: () => void;
  onLibrary: () => void;
}

/** Two bars over the page. The text between them stays visible to judge its size. */
export function ReaderMenu({ title, canShrink, canGrow, onResize, onContents, onLibrary }: Props) {
  return (
    <>
      <View style={[styles.bar, styles.top]}>
        <Button label="Library" onPress={onLibrary} />
        <Text allowFontScaling={false} numberOfLines={1} style={styles.title}>{title}</Text>
      </View>
      <View style={[styles.bar, styles.bottom]}>
        <Button label="Contents" onPress={onContents} />
        <View style={styles.sizes}>
          <Button label="A−" disabled={!canShrink} onPress={() => onResize(-1)} />
          <Button label="A+" disabled={!canGrow} onPress={() => onResize(1)} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute", left: 0, right: 0, padding: 14, gap: 16, backgroundColor: WHITE, borderColor: BLACK,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
  },
  top: { top: 0, borderBottomWidth: 2 },
  bottom: { bottom: 0, borderTopWidth: 2 },
  title: { flex: 1, fontSize: 17, color: BLACK, fontFamily: "serif", textAlign: "right" },
  sizes: { flexDirection: "row", gap: 14 },
});

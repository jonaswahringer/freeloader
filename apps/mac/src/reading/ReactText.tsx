import { FlatList, StyleSheet, Text, View } from "react-native";
import { colors } from "../ui/colors.ts";
import type { StyledParagraph, StyledRun } from "./styled-text.ts";

const FONTS = { serif: "ui-serif", system: "System", mono: "ui-monospace" } as const;

/**
 * The same chapter without the native text view, to see how far React Native
 * alone gets. Each paragraph is a Text of its own, so a selection ends with it.
 * It can't draw SVG, so a picture is only described.
 */
export function ReactText({ paragraphs }: { paragraphs: readonly StyledParagraph[] }) {
  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={paragraphs}
      keyExtractor={(_, index) => String(index)}
      renderItem={({ item }) => (
        <View style={{ paddingLeft: item.indent, marginTop: item.spaceBefore }}>
          {item.marker !== undefined && <Text style={[styles.marker, runStyle(item.runs[0]!), { width: item.indent - 7, lineHeight: item.lineHeight }]}>{item.marker}</Text>}
          <Text selectable style={{ lineHeight: item.lineHeight }}>
            {item.picture && <Text style={runStyle({ ...item.runs[0]!, color: "secondary" })}>[{item.picture.description || "Picture"}] {item.number}</Text>}
            {item.runs.map((run, i) => <Text key={i} style={runStyle(run)}>{run.text}</Text>)}
          </Text>
        </View>
      )}
    />
  );
}

function runStyle({ size, font, bold, italic, color }: StyledRun) {
  return {
    fontSize: size,
    fontFamily: FONTS[font],
    fontWeight: bold ? ("bold" as const) : ("normal" as const),
    fontStyle: italic ? ("italic" as const) : ("normal" as const),
    color: color === "secondary" ? colors.secondary : colors.text,
  };
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: 32, width: "100%", maxWidth: 744, alignSelf: "center" },
  marker: { position: "absolute", left: 0, textAlign: "right" },
});

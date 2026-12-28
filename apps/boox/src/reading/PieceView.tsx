import { segments, type Piece } from "@freeloader/reader";
import { StyleSheet, Text, View, type TextProps } from "react-native";
import { BLACK } from "../ui/theme.ts";
import { displayText, inlineStyle, type PieceStyle } from "./typography.ts";

interface Props {
  piece: Piece;
  style: PieceStyle;
  start: number;
  end: number;
  onTextLayout?: TextProps["onTextLayout"];
}

/** Draws the characters of a piece from `start` to `end`. Measuring and reading use the same view. */
export function PieceView({ piece, style, start, end, onTextLayout }: Props) {
  if (piece.cells) {
    return (
      <View style={styles.row}>
        {piece.cells.map((cell, i) => (
          <View key={i} style={styles.cell}>
            <Run piece={piece} style={style} start={cell.start} end={cell.end} />
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={{ paddingLeft: style.indent }}>
      {style.rule && <View style={styles.rule} />}
      {piece.marker !== undefined && start === 0 && (
        <Text allowFontScaling={false} numberOfLines={1} style={[style.text, styles.marker, { width: style.indent - 6 }]}>{piece.marker}</Text>
      )}
      <Run piece={piece} style={style} start={start} end={end} onTextLayout={onTextLayout} />
    </View>
  );
}

function Run({ piece, style, start, end, onTextLayout }: Props) {
  return (
    <Text allowFontScaling={false} textBreakStrategy="simple" android_hyphenationFrequency="none" style={style.text} onTextLayout={onTextLayout}>
      {start === end
        ? " " // an empty line still takes up its height
        : segments(piece, start, end).map((segment, i) =>
            segment.styles.length === 0 ? segment.text : <Text key={i} style={inlineStyle(segment, style.text)}>{displayText(segment)}</Text>)}
    </Text>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", borderBottomWidth: 1, borderColor: BLACK },
  cell: { flex: 1, paddingVertical: 4, paddingRight: 8 },
  marker: { position: "absolute", left: 0, textAlign: "right" },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 2, backgroundColor: BLACK },
});

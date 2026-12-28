import { rowOnPage, type Line, type MeasuredPiece, type Piece } from "@freeloader/reader";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { PieceView } from "./PieceView.tsx";
import { pieceStyle } from "./typography.ts";

/** Few enough that a tap is answered between two batches. */
const BATCH = 60;

interface Props {
  pieces: readonly Piece[];
  textSize: number;
  width: number;
  pageHeight: number;
  /** `pieces` as they were set: a row too high for a page has lost its columns. */
  onMeasured: (measured: MeasuredPiece[], pieces: Piece[]) => void;
}

/** Sets a chapter outside the screen, batch by batch, and reports where its lines break. */
export function ChapterMeasurer({ pieces, textSize, width, pageHeight, onMeasured }: Props) {
  const [first, setFirst] = useState(0);
  const [split, setSplit] = useState<ReadonlyMap<number, Piece>>(new Map());
  const measured = useRef<MeasuredPiece[]>([]);
  const waiting = useRef(new Set<number>());
  const batch = pieces.slice(first, first + BATCH);
  if (waiting.current.size === 0) batch.forEach((_, i) => waiting.current.add(first + i));

  const report = (index: number, lines: Line[], spaceBefore: number) => {
    if (!waiting.current.delete(index)) return;
    measured.current[index] = { lines, spaceBefore };
    if (waiting.current.size > 0) return;
    if (first + BATCH < pieces.length) setFirst(first + BATCH);
    else onMeasured(measured.current, pieces.map((piece, i) => split.get(i) ?? piece));
  };

  const reportRow = (index: number, row: Piece, height: number, spaceBefore: number) => {
    const fitting = rowOnPage(row, height, pageHeight);
    if (fitting === row) report(index, [{ end: row.text.length, height }], spaceBefore);
    else setSplit((old) => new Map(old).set(index, fitting)); // set again, now as lines
  };

  return (
    <View style={[styles.offscreen, { width, left: -2 * width }]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      {batch.map((original, i) => {
        const index = first + i;
        const piece = split.get(index) ?? original;
        const style = pieceStyle(piece, textSize);
        const end = piece.text.length;
        return (
          <View
            key={index}
            collapsable={false}
            {...(piece.cells && {
              onLayout: (e) => reportRow(index, piece, Math.ceil(e.nativeEvent.layout.height), style.spaceBefore),
            })}
          >
            <PieceView
              piece={piece}
              style={style}
              start={0}
              end={end}
              onTextLayout={(e) => report(index, toLines(e.nativeEvent.lines, end, style.text.lineHeight), style.spaceBefore)}
            />
          </View>
        );
      })}
    </View>
  );
}

function toLines(lines: readonly { text: string }[], end: number, height: number): Line[] {
  let at = 0;
  const out = lines.map((line) => ({ end: Math.min((at += line.text.length), end), height }));
  // Whatever the system leaves out of its last line still has to be on a page.
  if (out.length > 0) out[out.length - 1]!.end = end;
  return out.length > 0 ? out : [{ end, height }];
}

const styles = StyleSheet.create({ offscreen: { position: "absolute", top: 0 } });

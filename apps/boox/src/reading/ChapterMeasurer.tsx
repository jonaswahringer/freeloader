import type { Line, MeasuredPiece, Piece } from "@freeloader/reader";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { StoredPictures } from "../library/picture-store.ts";
import { pictureBox } from "./PictureView.tsx";
import { PieceView } from "./PieceView.tsx";
import { pieceStyle } from "./typography.ts";
import type { PageArea } from "./useChapterLayout.tsx";

/** Few enough that a tap is answered between two batches. */
const BATCH = 60;

interface Props {
  pieces: readonly Piece[];
  textSize: number;
  area: PageArea;
  pictures: StoredPictures;
  onMeasured: (measured: MeasuredPiece[]) => void;
}

/** Sets a chapter outside the screen, batch by batch, and reports where its lines break. */
export function ChapterMeasurer({ pieces, textSize, area, pictures, onMeasured }: Props) {
  const [first, setFirst] = useState(0);
  const measured = useRef<MeasuredPiece[]>([]);
  const waiting = useRef(new Set<number>());
  const batch = pieces.slice(first, first + BATCH);
  if (waiting.current.size === 0) batch.forEach((_, i) => waiting.current.add(first + i));

  const report = (index: number, lines: Line[], spaceBefore: number) => {
    if (!waiting.current.delete(index)) return;
    measured.current[index] = { lines, spaceBefore };
    if (waiting.current.size > 0) return;
    if (first + BATCH < pieces.length) setFirst(first + BATCH);
    else onMeasured(measured.current);
  };

  return (
    <View style={[styles.offscreen, { width: area.width, left: -2 * area.width }]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      {batch.map((piece, i) => {
        const index = first + i;
        const style = pieceStyle(piece, textSize);
        const end = piece.text.length;
        // A picture's size is known, so only its room is set here, and nothing is loaded.
        const picture = piece.picture && pictureBox(piece, style, pictures, textSize, area);
        if (picture) {
          return <View key={index} collapsable={false} style={{ height: picture.height }} onLayout={() => report(index, [{ end, height: picture.height }], style.spaceBefore)} />;
        }
        return (
          <View
            key={index}
            collapsable={false}
            {...(piece.cells && {
              onLayout: (e) => report(index, [{ end, height: Math.ceil(e.nativeEvent.layout.height) }], style.spaceBefore),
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

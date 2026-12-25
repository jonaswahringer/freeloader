import { pageAt, type Place } from "@freeloader/reader";
import { StyleSheet, View } from "react-native";
import { PictureView } from "./PictureView.tsx";
import { PieceView } from "./PieceView.tsx";
import { pieceStyle } from "./typography.ts";
import type { ChapterLayout } from "./useChapterLayout.tsx";

/** One page, drawn at once. */
export function PageView({ layout, at }: { layout: ChapterLayout; at: Place["at"] }) {
  const page = layout.pages[pageAt(layout.pages, at)]!;
  return (
    <View style={styles.page}>
      {page.slices.map((slice) => {
        const piece = layout.pieces[slice.piece]!;
        // The space or line feed a line ends with would start another line here.
        const style = pieceStyle(piece, layout.textSize);
        const end = slice.end > slice.start && /\s/.test(piece.text[slice.end - 1]!) ? slice.end - 1 : slice.end;
        return (
          <View key={slice.piece} style={{ marginTop: slice.spaceBefore }}>
            {piece.picture
              ? <PictureView piece={piece} style={style} pictures={layout.pictures} textSize={layout.textSize} area={layout.area} />
              : <PieceView piece={piece} style={style} start={slice.start} end={end} />}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, overflow: "hidden" } });

import { pictureSize, type Piece } from "@freeloader/reader";
import { Image } from "expo-image";
import { StyleSheet, Text, View } from "react-native";
import type { StoredPictures } from "../library/picture-store.ts";
import type { PieceStyle } from "./typography.ts";
import type { PageArea } from "./useChapterLayout.tsx";

interface Props {
  piece: Piece;
  style: PieceStyle;
  pictures: StoredPictures;
  textSize: number;
  area: PageArea;
}

/** The part of a page a picture may fill, so that its caption fits below it. */
const LARGEST = 0.8;
/** A digit or bracket is about this wide, in multiples of the text size. */
const NUMBER_WIDTH = 0.6;

/** The room a picture takes on the page, in whole points. */
export function pictureBox(piece: Piece, style: PieceStyle, pictures: StoredPictures, textSize: number, area: PageArea): { width: number; height: number } {
  const number = piece.number === undefined ? 0 : (piece.number.length + 2) * NUMBER_WIDTH * style.text.fontSize;
  const { width, height } = pictureSize(pictures[piece.picture!.id]!, textSize, { width: area.width - style.indent - number, height: area.height * LARGEST });
  return { width: Math.floor(width), height: Math.ceil(height) };
}

/** Draws a figure or a formula, the formula with its number at the end of the line. */
export function PictureView({ piece, style, pictures, textSize, area }: Props) {
  const box = pictureBox(piece, style, pictures, textSize, area);
  return (
    <View style={[styles.line, { height: box.height, paddingLeft: style.indent }]}>
      <Image
        source={pictures[piece.picture!.id]!.uri}
        style={box}
        contentFit="contain"
        // Nothing may move or fade on an e-ink screen.
        autoplay={false}
        transition={0}
        // It is a file on this device already.
        cachePolicy="memory"
        accessibilityLabel={piece.picture!.description}
      />
      {piece.number !== undefined && <Text allowFontScaling={false} style={style.text}>{piece.number}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});

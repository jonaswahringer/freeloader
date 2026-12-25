import type { Cursor } from "@freeloader/reader";
import { requireNativeView } from "expo";
import { useMemo } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import type { Pictures, StyledParagraph } from "../../src/reading/styled-text.ts";

interface TextPlace {
  paragraph: number;
  offset: number;
}

const NativeChapterText = requireNativeView<ViewProps & {
  content: string;
  pictures: string;
  place: TextPlace;
  onPosition(event: NativeSyntheticEvent<TextPlace>): void;
  onSelection(event: NativeSyntheticEvent<{ start: TextPlace; end: TextPlace }>): void;
}>("ChapterText");

interface Props {
  paragraphs: readonly StyledParagraph[];
  /** Those the paragraphs show, by id. */
  pictures: Pictures;
  /** Scrolls here whenever it changes. */
  at: Cursor;
  onPosition(at: Cursor): void;
  onSelection(start: Cursor, end: Cursor): void;
}

/** A chapter that scrolls and selects like text in any Mac app. One paragraph is one piece of the book. */
export function ChapterText({ paragraphs, pictures, at, onPosition, onSelection }: Props) {
  // One string is much quicker to pass to native code than thousands of objects.
  const content = useMemo(() => JSON.stringify(paragraphs), [paragraphs]);
  const drawings = useMemo(() => JSON.stringify(pictures), [pictures]);
  const place = useMemo(() => ({ paragraph: at.piece, offset: at.offset }), [at]);
  return (
    <NativeChapterText
      style={{ flex: 1 }}
      content={content}
      pictures={drawings}
      place={place}
      onPosition={(event) => onPosition(cursor(event.nativeEvent))}
      onSelection={(event) => onSelection(cursor(event.nativeEvent.start), cursor(event.nativeEvent.end))}
    />
  );
}

const cursor = ({ paragraph, offset }: TextPlace): Cursor => ({ piece: paragraph, offset });

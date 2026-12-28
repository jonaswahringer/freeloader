import type { Book } from "@freeloader/core";
import { firstPlace, pageAt, positionOf, restorePlace, settlePlace, tapAction, turnPage, type Direction, type Place } from "@freeloader/reader";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { usePageKeys } from "../../modules/page-keys/index.ts";
import type { Library } from "../library/library.ts";
import { BLACK } from "../ui/theme.ts";
import { ContentsScreen } from "./ContentsScreen.tsx";
import { PageView } from "./PageView.tsx";
import { ReaderMenu } from "./ReaderMenu.tsx";
import { DEFAULT_TEXT_SIZE, nextTextSize } from "./typography.ts";
import { useChapterLayout, type ChapterLayout, type PageArea } from "./useChapterLayout.tsx";

interface Props {
  book: Book;
  library: Library;
  onClose: () => void;
}

export function ReaderScreen({ book, library, onClose }: Props) {
  const [place, setPlace] = useState<Place>(() => {
    const saved = library.position(book.id);
    return saved ? restorePlace(book, saved) : firstPlace(book);
  });
  const [textSize, setTextSize] = useState(() => library.textSize ?? DEFAULT_TEXT_SIZE);
  const [area, setArea] = useState<PageArea | null>(null);
  const [panel, setPanel] = useState<"none" | "menu" | "contents">("none");
  const { layout, measurer } = useChapterLayout(book, place.chapter, textSize, area);

  // Before the first drawing, so that no other text size or rotation can move the place.
  if (layout) {
    const settled = settlePlace(place, layout.pages);
    if (settled !== place) setPlace(settled);
  }

  // Until a new layout is ready the old page stays, rather than flashing an empty one.
  const shown = useRef<{ layout: ChapterLayout; place: Place } | null>(null);
  if (layout) shown.current = { layout, place };

  useEffect(() => {
    if (layout) library.savePosition(book.id, positionOf(book, place, layout.pieces, layout.pages));
  }, [library, book, place, layout]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (panel === "none") onClose();
      else setPanel("none");
      return true;
    });
    return () => subscription.remove();
  }, [panel, onClose]);

  const turn = (direction: Direction) => {
    const next = layout && turnPage(place, layout.pages, direction, book.chapters.length);
    if (next) setPlace(next);
  };
  const resize = (step: 1 | -1) => {
    const size = nextTextSize(textSize, step);
    if (size === null) return;
    library.textSize = size;
    setTextSize(size);
  };

  if (panel === "contents") {
    return (
      <ContentsScreen
        book={book}
        current={place.chapter}
        onClose={() => setPanel("none")}
        onPick={(chapter) => {
          setPlace({ chapter, at: { piece: 0, offset: 0 } });
          setPanel("none");
        }}
      />
    );
  }

  const view = shown.current;
  return (
    <View style={styles.screen}>
      <PageKeys onTurn={turn} />
      <Pressable
        style={styles.touch}
        accessibilityLabel="Page"
        onPress={(e) => {
          const action = tapAction(e.nativeEvent.pageX, (area?.width ?? 0) + 2 * MARGIN);
          if (panel === "menu") setPanel("none");
          else if (action === "menu") setPanel("menu");
          else turn(action);
        }}
      >
        <View
          style={styles.page}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setArea({ width: Math.floor(width), height: Math.floor(height) });
          }}
        >
          {view && <PageView layout={view.layout} at={view.place.at} />}
        </View>
        <View style={styles.footer}>
          <Text allowFontScaling={false} numberOfLines={1} style={[styles.status, styles.chapter]}>{view && book.chapters[view.place.chapter]!.title}</Text>
          <Text allowFontScaling={false} style={styles.status}>
            {view && `${pageAt(view.layout.pages, view.place.at) + 1} / ${view.layout.pages.length}`}
          </Text>
        </View>
      </Pressable>
      {measurer}
      {panel === "menu" && (
        <ReaderMenu
          title={book.title}
          canShrink={nextTextSize(textSize, -1) !== null}
          canGrow={nextTextSize(textSize, 1) !== null}
          onResize={resize}
          onContents={() => setPanel("contents")}
          onLibrary={onClose}
        />
      )}
    </View>
  );
}

/** Listens only while the page is on screen; the contents list has its own use for the keys. */
function PageKeys({ onTurn }: { onTurn: (direction: Direction) => void }) {
  usePageKeys(onTurn);
  return null;
}

const MARGIN = 28;

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: "hidden" },
  touch: { flex: 1, paddingHorizontal: MARGIN, paddingTop: 24 },
  page: { flex: 1 },
  footer: { height: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 },
  chapter: { flexShrink: 1 },
  status: { fontSize: 14, color: BLACK },
});

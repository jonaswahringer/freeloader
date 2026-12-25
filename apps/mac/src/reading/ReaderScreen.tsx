import type { Book } from "@freeloader/core";
import { chapterPieces, firstPlace, positionAt, restorePlace, type Cursor } from "@freeloader/reader";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ChapterText } from "../../modules/chapter-text/index.tsx";
import { macShell, useMenuCommands } from "../../modules/mac-shell/index.ts";
import { positions } from "../document/positions.ts";
import { commandsFor, type CommandId } from "../shell/commands.ts";
import { ChapterList } from "./ChapterList.tsx";
import { ReactText } from "./ReactText.tsx";
import { colors } from "../ui/colors.ts";
import { styledParagraphs, TEXT_SIZES } from "./styled-text.ts";

interface Props {
  windowId: number;
  path: string;
  book: Book;
}

const START: Cursor = { piece: 0, offset: 0 };

function openingPlace(book: Book): { chapter: number; at: Cursor } {
  const saved = positions.load(book.id);
  const { chapter, at } = saved ? restorePlace(book, saved) : firstPlace(book);
  return { chapter, at: at === "end" ? START : at };
}

export function ReaderScreen({ windowId, path, book }: Props) {
  const [place, setPlace] = useState(() => openingPlace(book));
  const [textSize, setTextSize] = useState<number>(TEXT_SIZES.standard);
  const [sidebar, setSidebar] = useState(true);
  const [reactText, setReactText] = useState(false);

  const pieces = useMemo(() => chapterPieces(book.chapters[place.chapter]!), [book, place.chapter]);
  const paragraphs = useMemo(() => styledParagraphs(pieces, textSize, book.pictures), [pieces, textSize, book]);
  // Only this chapter's: a book can hold many megabytes of them.
  const pictures = useMemo(() => Object.fromEntries(pieces.flatMap(({ picture }) => (picture ? [[picture.id, book.pictures![picture.id]!]] : []))), [pieces, book]);

  useEffect(() => {
    void macShell.setDocument(windowId, path, book.title);
  }, [windowId, path, book]);

  const goTo = useCallback((chapter: number) => {
    setPlace({ chapter, at: START });
    positions.save(book.id, positionAt(book, chapter, chapterPieces(book.chapters[chapter]!), START));
  }, [book]);
  // The text already is where it says, so this must not send it there again.
  const remember = useCallback((at: Cursor) => positions.save(book.id, positionAt(book, place.chapter, pieces, at)), [book, place.chapter, pieces]);

  const commands = useMemo(() => commandsFor({
    book: { chapter: place.chapter, chapterCount: book.chapters.length },
    textSize: { ...TEXT_SIZES, value: textSize },
    sidebar,
    reactText,
  }), [book, place.chapter, textSize, sidebar, reactText]);
  useMenuCommands(windowId, commands, (id: CommandId) => {
    switch (id) {
      case "actualSize": return setTextSize(TEXT_SIZES.standard);
      case "biggerText": return setTextSize((size) => Math.min(TEXT_SIZES.largest, size + 1));
      case "smallerText": return setTextSize((size) => Math.max(TEXT_SIZES.smallest, size - 1));
      case "toggleSidebar": return setSidebar((shown) => !shown);
      case "toggleReactText": return setReactText((on) => !on);
      case "nextChapter": return goTo(place.chapter + 1);
      case "previousChapter": return goTo(place.chapter - 1);
      case "firstChapter": return goTo(0);
      case "lastChapter": return goTo(book.chapters.length - 1);
    }
  });

  return (
    <View style={styles.screen}>
      {sidebar && <ChapterList chapters={book.chapters} current={place.chapter} onChoose={goTo} />}
      {sidebar && <View style={styles.divider} />}
      {reactText
        ? <ReactText key={place.chapter} paragraphs={paragraphs} />
        : <ChapterText paragraphs={paragraphs} pictures={pictures} at={place.at} onPosition={remember} onSelection={() => {}} />}
    </View>
  );
}

const styles = StyleSheet.create({ 
  screen: { flex: 1, flexDirection: "row" },
  divider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.line },
});

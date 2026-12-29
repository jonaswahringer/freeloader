import { chapterPieces, paginate, type Page, type Piece } from "@freeloader/reader";
import { useState, type ReactElement } from "react";
import type { LibraryBook } from "../library/library.ts";
import type { StoredPictures } from "../library/picture-store.ts";
import { ChapterMeasurer } from "./ChapterMeasurer.tsx";

/** What decides how large everything on a page is. */
export interface PageSetting {
  textSize: number;
  area: PageArea;
  pictures: StoredPictures;
}

export interface ChapterLayout {
  setting: PageSetting;
  pieces: readonly Piece[];
  pages: readonly Page[];
}

export interface PageArea {
  width: number;
  height: number;
}

/**
 * The pages of a chapter, or null until it is laid out. The chapters on either
 * side are laid out ahead, so that turning into them doesn't wait. The caller
 * has to render `measurer`.
 */
export function useChapterLayout({ book, pictures }: LibraryBook, chapter: number, textSize: number, area: PageArea | null) {
  const [done, setDone] = useState<ReadonlyMap<string, ChapterLayout>>(new Map());
  if (!area) return { layout: null, measurer: null };

  const setting: PageSetting = { textSize, area, pictures };
  const settingKey = `${textSize}/${area.width}x${area.height}`;
  const keyOf = (index: number) => `${settingKey}/${index}`;
  const wanted = [chapter, chapter + 1, chapter - 1].find((i) => book.chapters[i] && !done.has(keyOf(i)));

  let measurer: ReactElement | null = null;
  if (wanted !== undefined) {
    const pieces = chapterPieces(book.chapters[wanted]!);
    measurer = (
      <ChapterMeasurer
        key={keyOf(wanted)}
        pieces={pieces}
        setting={setting}
        onMeasured={(measured, setPieces) => {
          const layout = { setting, pieces: setPieces, pages: paginate(setPieces, measured, area.height) };
          setDone((old) => new Map([...old].filter(([key]) => key.startsWith(`${settingKey}/`))).set(keyOf(wanted), layout));
        }}
      />
    );
  }
  return { layout: done.get(keyOf(chapter)) ?? null, measurer };
}

import type { Book, Chapter } from "@freeloader/core";
import { chapterPieces, paginate, type MeasuredPiece, type Page, type Piece } from "@freeloader/reader";
import { registerRootComponent } from "expo";
import { useEffect, useRef, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import type { StoredPictures } from "../src/library/picture-store.ts";
import { ChapterMeasurer } from "../src/reading/ChapterMeasurer.tsx";
import { PageView } from "../src/reading/PageView.tsx";
import { cases } from "./cases.ts";

/**
 * A screen in place of the app: does every page come out as high as planned? If
 * Android broke a line elsewhere when drawing than when measuring, a page would
 * be higher, and its last line would be cut off.
 */
const HEIGHT = 720;
interface Job {
  path: string;
  textSize: number;
  chapter: Chapter;
  pictures: StoredPictures;
}

/** Only the sizes count here, so the pictures themselves stay empty. */
const sizesOf = ({ pictures = {} }: Book): StoredPictures =>
  Object.fromEntries(Object.entries(pictures).map(([id, { width, height }]) => [id, { uri: "", width, height }]));

async function allJobs(): Promise<Job[]> {
  const jobs: Job[] = [];
  for (const file of cases) {
    const book = await file.open();
    const pictures = sizesOf(book);
    for (const textSize of [15, 21, 36]) for (const chapter of book.chapters) jobs.push({ path: file.path, textSize, chapter, pictures });
  }
  return jobs;
}

function Loader() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  useEffect(() => void allJobs().then(setJobs), []);
  return jobs && <PageCheck jobs={jobs} />;
}

function PageCheck({ jobs }: { jobs: Job[] }) {
  const width = Math.floor(useWindowDimensions().width) - 56;
  const area = { width, height: HEIGHT };
  const [index, setIndex] = useState(0);
  const [set, setSet] = useState<{ measured: MeasuredPiece[]; pieces: Piece[] } | null>(null);
  const totals = useRef({ pages: 0, wrong: 0 });
  const left = useRef(0);
  const job = jobs[index];
  if (!job) return <Text style={{ padding: 40, fontSize: 16 }}>{JSON.stringify(totals.current)}</Text>;

  const { path, textSize, chapter, pictures } = job;
  const setting = { textSize, area, pictures };
  if (!set) {
    return (
      <ChapterMeasurer
        key={index}
        pieces={chapterPieces(chapter)}
        setting={setting}
        onMeasured={(measured, pieces) => setSet({ measured, pieces })}
      />
    );
  }

  const { measured, pieces } = set;
  const pages = paginate(pieces, measured, HEIGHT);
  if (left.current === 0) left.current = pages.length;
  const check = (page: number, height: number) => {
    totals.current.pages++;
    const planned = plannedHeight(pages[page]!, measured);
    if (Math.abs(height - planned) > 1 || planned > HEIGHT) {
      totals.current.wrong++;
      console.log(`page-check WRONG ${path} at ${textSize}, "${chapter.title}", page ${page + 1}: ${height}, planned ${planned}`);
    }
    if (--left.current > 0) return;
    if (index === jobs.length - 1) console.log(`page-check done: ${totals.current.pages} pages, ${totals.current.wrong} wrong`);
    setSet(null);
    setIndex(index + 1);
  };
  return (
    <View key={index} style={{ width }}>
      {pages.map((_, i) => (
        <View key={i} style={{ position: "absolute", width }} collapsable={false} onLayout={(e) => check(i, e.nativeEvent.layout.height)}>
          <PageView layout={{ setting, pieces, pages }} at={{ piece: pages[i]!.slices[0]!.piece, offset: pages[i]!.slices[0]!.start }} />
        </View>
      ))}
    </View>
  );
}

function plannedHeight(page: Page, measured: readonly MeasuredPiece[]): number {
  return page.slices.reduce((sum, { piece, start, end, spaceBefore }) => {
    const lines = measured[piece]!.lines;
    // An empty line starts and ends at the same place.
    const shown = lines.filter((line, i) => (i === 0 ? 0 : lines[i - 1]!.end) >= start && line.end <= end);
    return sum + spaceBefore + shown.reduce((height, line) => height + line.height, 0);
  }, 0);
}

registerRootComponent(Loader);

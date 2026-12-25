import { decodeText, fileName, resolveReference, stem, type SourceFile } from "../text/source.ts";

const MARKDOWN = /\.(md|markdown|mdown|mkdn)$/i;
const IGNORED_DIRECTORY = /(^|\/)(\.[^/]+|node_modules|vendor|pods|deriveddata|build|dist)\//i;
const IGNORED_FILE = new Set(["license", "licence", "contributing", "code_of_conduct", "security", "changelog", "summary"]);
/** Files that state the order of the chapters: MkDocs and mdBook. */
const CONTROL = ["mkdocs.yml", "mkdocs.yaml", "summary.md"];

export function isMarkdownFile(path: string): boolean {
  return MARKDOWN.test(path);
}

/** The chapter files of a folder in reading order: declared order first, then README, numbers, names. */
export function chapterFiles(files: readonly SourceFile[]): SourceFile[] {
  const chapters = files
    .filter((f) => isMarkdownFile(f.path) && !IGNORED_DIRECTORY.test(f.path) && !IGNORED_FILE.has(stem(f.path).toLowerCase()))
    .sort((a, b) => comparePaths(a.path, b.path));
  for (const name of CONTROL) {
    const control = files
      .filter((f) => fileName(f.path).toLowerCase() === name && !IGNORED_DIRECTORY.test(f.path))
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length)[0];
    if (!control) continue;
    const declared: SourceFile[] = [];
    for (const [reference] of decodeText(control).matchAll(/[^\s"':()[\],<>#]+\.(?:md|markdown|mdown|mkdn)\b/gi)) {
      const path = resolveReference(control.path, reference);
      const match = chapters.find((f) => f.path === path) ?? chapters.find((f) => `/${f.path}`.endsWith(`/${reference.replace(/^\.\//, "")}`));
      if (match && !declared.includes(match)) declared.push(match);
    }
    if (declared.length > 0) return [...declared, ...chapters.filter((f) => !declared.includes(f))];
  }
  return chapters;
}

/** Folder by folder; in each, README first, then numbered names by number, then the rest by name. */
function comparePaths(a: string, b: string): number {
  const x = a.toLowerCase().split("/");
  const y = b.toLowerCase().split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    const kx = nameKey(x[i]!);
    const ky = nameKey(y[i]!);
    if (kx.group !== ky.group) return kx.group - ky.group;
    if (kx.number !== ky.number) return kx.number - ky.number;
    // Plain code-unit order: the same on every device, unlike a locale's.
    return x[i]! < y[i]! ? -1 : 1;
  }
  return x.length - y.length;
}

function nameKey(name: string): { group: number; number: number } {
  if (/^(readme|index)\.\w+$/.test(name)) return { group: 0, number: 0 };
  const digits = /^\d+/.exec(name)?.[0];
  return digits ? { group: 1, number: Number(digits) } : { group: 2, number: 0 };
}

import { anchorKey, decodeText, isExternal, resolveReference, type SourceFile } from "../text/source.ts";
import { attribute, childrenOf, isElement, parseDocument, rawText, find } from "./blocks.ts";
import type { DefaultTreeAdapterTypes as T } from "parse5";

export interface SiteVolume {
  title: string;
  /** Pages in reading order. The host fetches them and passes them to `importHtml`. */
  pages: { title: string; url: string }[];
}

/**
 * Reads the contents page of a book site such as aosabook.org: each H2 is a
 * volume, and each table row under it links a chapter. Returns no volumes for
 * an ordinary article.
 */
export function readSiteIndex(page: SourceFile): { title?: string; volumes: SiteVolume[] } {
  const document = parseDocument(decodeText(page));
  const volumes: SiteVolume[] = [];
  let current: SiteVolume | undefined;
  const visit = (node: T.Node) => {
    for (const child of childrenOf(node)) {
      if (!isElement(child)) continue;
      if (child.tagName === "h2") {
        current = { title: clean(rawText(child)), pages: [] };
        volumes.push(current);
      } else if (child.tagName === "tr" && current) {
        addRow(current, child);
      } else visit(child);
    }
  };
  // One row is one chapter: its first link to a page of this site. Links
  // after it go to the authors.
  const addRow = (volume: SiteVolume, row: T.Element) => {
    const link = find(row, (e) => e.tagName === "a" && attribute(e, "href") !== undefined);
    if (!link) return;
    const url = resolveReference(page.path, attribute(link, "href")!).replace(/#.*$/, "");
    const title = clean(rawText(link));
    if (!title || !/\.html?$/i.test(url) || !sameSite(page.path, url)) return;
    if (!volume.pages.some((p) => anchorKey(p.url) === anchorKey(url))) volume.pages.push({ title, url });
  };
  visit(document);
  const head = find(document, (e) => e.tagName === "title");
  const title = head ? clean(rawText(head)) : "";
  return { ...(title ? { title } : {}), volumes: volumes.filter((v) => v.pages.length > 0) };
}

function sameSite(a: string, b: string): boolean {
  const origin = (url: string) => (isExternal(url) ? url.split("/").slice(0, 3).join("/").toLowerCase() : "");
  return origin(a) === origin(b);
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

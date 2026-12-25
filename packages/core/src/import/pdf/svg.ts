/**
 * Just enough XML for the SVG an engine writes for a page: elements and
 * attributes, nothing between them. Values stay as they are written.
 */
export interface SvgNode {
  readonly tag: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: SvgNode[];
}

export function parseSvg(source: string): SvgNode {
  const root: SvgNode = { tag: "", attributes: new Map(), children: [] };
  const open = [root];
  for (let at = source.indexOf("<"); at >= 0; at = source.indexOf("<", at)) {
    // No ">" can be inside a value: it would be written as an entity.
    const end = source.indexOf(">", at);
    if (end < 0) break;
    const tag = source.slice(at + 1, end);
    at = end;
    if (tag.startsWith("?") || tag.startsWith("!")) continue;
    if (tag.startsWith("/")) {
      if (open.length > 1) open.pop();
      continue;
    }
    const isEmpty = tag.endsWith("/");
    const node: SvgNode = { tag: /^[^\s/]+/.exec(tag)![0], attributes: attributesOf(tag), children: [] };
    open[open.length - 1]!.children.push(node);
    if (!isEmpty) open.push(node);
  }
  return root.children[0] ?? root;
}

/** By hand and not with a pattern: a value can be a picture of several megabytes. */
function attributesOf(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = 0; ; ) {
    const equals = tag.indexOf('="', at);
    if (equals < 0) return out;
    const end = tag.indexOf('"', equals + 2);
    if (end < 0) return out;
    out.set(tag.slice(tag.lastIndexOf(" ", equals) + 1, equals).trim(), tag.slice(equals + 2, end));
    at = end + 1;
  }
}

export function writeSvg({ tag, attributes, children }: SvgNode): string {
  let out = `<${tag}`;
  for (const [name, value] of attributes) out += ` ${name}="${value}"`;
  if (children.length === 0) return `${out}/>`;
  out += ">";
  for (const child of children) out += writeSvg(child);
  return `${out}</${tag}>`;
}

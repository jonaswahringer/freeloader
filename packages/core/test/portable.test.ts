import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * The type checker already rejects Node, Bun and DOM names in the core, because its
 * tsconfig has none of them. This covers what types can't: imports by name.
 */
test("the core imports nothing that is tied to a platform", () => {
  const root = new URL("../src/", import.meta.url);
  const allowed = new Set(Object.keys(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).dependencies));
  allowed.add("mdast"); // types only
  for (const path of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!path.endsWith(".ts")) continue;
    const source = readFileSync(new URL(path, root), "utf8");
    for (const [, name] of source.matchAll(/from "([^"]+)"/g)) {
      const bare = name!.startsWith("@") ? name!.split("/").slice(0, 2).join("/") : name!.split("/")[0]!;
      assert.ok(name!.startsWith(".") || allowed.has(bare), `${path} imports ${name}`);
    }
    assert.doesNotMatch(source, /\b(process|Buffer|require|window|document\.cookie|__dirname)\b\s*[.(]/, path);
  }
});

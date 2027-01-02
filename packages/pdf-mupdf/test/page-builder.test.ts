import assert from "node:assert/strict";
import { test } from "node:test";
import { PageBuilder } from "../src/page-builder.ts";

/** The style of a letter in a font that sets no flags. */
function style(name: string): string {
  const builder = new PageBuilder([0, 0, 100, 100]);
  builder.beginLine([0, 0, 10, 10], 1, 0);
  builder.char({ text: "a", x0: 0, x1: 5, y: 8, size: 10, font: { name, bold: false, italic: false, mono: false } });
  builder.endLine();
  const run = builder.page().lines[0]!.runs[0]!;
  return [run.bold && "bold", run.italic && "italic", run.smallCapitals && "small capitals"].filter(Boolean).join(" ");
}

test("fonts that set no flags are bold or italic by their name", () => {
  assert.deepEqual(["ABCDEF+CMBX10", "SFBX1200", "CMSSBX10", "LMBX12", "NimbusRomNo9L-Medi"].map(style), ["bold", "bold", "bold", "bold", "bold"]);
  assert.deepEqual(["CMTI10", "ABCDEF+CMSL8", "SFTI1000", "NimbusRomNo9L-ReguItal"].map(style), ["italic", "italic", "italic", "italic"]);
  assert.equal(style("CMBXTI10"), "bold italic");
  assert.deepEqual(["CMCSC10", "ABCDEF+SFCC1095", "LinLibertine-SmallCaps"].map(style), ["small capitals", "small capitals", "small capitals"]);
  assert.deepEqual(["CMR10", "CMMI10", "CMSY10", "CMBSY10", "Times-Roman"].map(style), ["", "", "", "", ""]);
});

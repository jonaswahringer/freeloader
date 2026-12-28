import { writeFileSync } from "node:fs";
import { bookJsonSchema } from "../src/index.ts";

/** Writes the published JSON Schema. A test fails when the file is out of date. */
const target = new URL("../schema/book-v1.schema.json", import.meta.url);
writeFileSync(target, `${JSON.stringify(bookJsonSchema(), null, 2)}\n`);

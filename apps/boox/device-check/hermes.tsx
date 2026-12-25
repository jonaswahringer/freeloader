import { registerRootComponent } from "expo";
import { Text } from "react-native";
import { openBookFile } from "@freeloader/reader";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import cases from "./cases.json";

/** A screen in place of the app: does the core give the same books in Hermes as in Node? */
const lines = [`Hermes: ${"HermesInternal" in globalThis}`];
for (const { path, text, expected } of cases) {
  const start = Date.now();
  let outcome: string;
  try {
    const book = openBookFile({ path, bytes: utf8ToBytes(text) });
    const took = Date.now() - start;
    outcome = `${bytesToHex(sha256(utf8ToBytes(JSON.stringify(book)))) === expected ? "same" : "DIFFERENT"} ${took} ms`;
  } catch (error) {
    outcome = `FAILED ${String(error)}`;
  }
  lines.push(`${path}: ${outcome}`);
}
for (const line of lines) console.log(`hermes-check ${line}`);

registerRootComponent(() => <Text style={{ padding: 40, fontSize: 16, color: "black", backgroundColor: "white" }}>{lines.join("\n")}</Text>);

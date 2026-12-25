import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { registerRootComponent } from "expo";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { cases } from "./cases.ts";

/** A screen in place of the app: does the core give the same books on the device as on the computer, PDFs included? */
async function check({ path, open, expected }: (typeof cases)[number]): Promise<string> {
  const start = Date.now();
  try {
    const book = await open();
    const took = Date.now() - start;
    return `${path}: ${bytesToHex(sha256(utf8ToBytes(JSON.stringify(book)))) === expected ? "same" : "DIFFERENT"}, ${took} ms`;
  } catch (error) {
    return `${path}: FAILED ${String(error)}`;
  }
}

function HermesCheck() {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    void (async () => {
      for (const one of cases) {
        const line = await check(one);
        console.log(`hermes-check ${line}`);
        setLines((old) => [...old, line]);
      }
      console.log(`hermes-check done, Hermes: ${"HermesInternal" in globalThis}`);
    })();
  }, []);
  return <Text style={{ padding: 40, fontSize: 16 }}>{lines.join("\n")}</Text>;
}

registerRootComponent(HermesCheck);

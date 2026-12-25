import { EventDecoder } from "@freeloader/core";
import { registerRootComponent } from "expo";
import { Directory, File, Paths } from "expo-file-system";
import { Text } from "react-native";
import { openDocument } from "../src/document/open-document.ts";

/**
 * In place of the app: imports every file in Documents/in, the way the app does,
 * and writes the books to Documents/out. `check-import.ts` compares them with the computer's.
 */
async function check(): Promise<void> {
  const out = new Directory(Paths.document, "out");
  out.create({ idempotent: true });
  const write = (name: string, content: unknown) => {
    const file = new File(out, name);
    file.create({ overwrite: true });
    file.write(JSON.stringify(content));
  };
  const facts: Record<string, unknown> = {
    hermes: "HermesInternal" in globalThis,
    webAssembly: typeof (globalThis as { WebAssembly?: unknown }).WebAssembly,
  };
  const times: Record<string, number> = {};
  for (const file of new Directory(Paths.document, "in").list()) {
    if (!(file instanceof File) || file.name === "relay.json") continue;
    const start = Date.now();
    const book = await openDocument(decodeURIComponent(file.uri.replace("file://", "")));
    times[file.name] = Date.now() - start;
    write(`${file.name}.json`, book);
  }
  const relay = new File(Paths.document, "in", "relay.json");
  if (relay.exists) facts["relay"] = await askAndCancel((JSON.parse(await relay.text()) as { url: string }).url);
  write("done", { ...facts, times });
}

/** React Native's fetch gives an answer only when it is complete; XMLHttpRequest gives it as it comes. */
function askAndCancel(url: string): Promise<{ answer: string[]; cancelled: string[] }> {
  const ask = (prompt: string, stopAtText: boolean) => new Promise<string[]>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const decoder = new EventDecoder();
    const seen: string[] = [];
    let read = 0;
    const take = () => {
      for (const event of decoder.push(request.responseText.slice(read))) {
        seen.push(event.type === "text" ? `text ${event.text}` : event.type);
        if (stopAtText && event.type === "text") {
          request.abort();
          resolve(seen);
        }
      }
      read = request.responseText.length;
    };
    request.open("POST", `${url}/ask`);
    request.setRequestHeader("content-type", "application/json");
    request.onprogress = take;
    request.onload = () => {
      take();
      resolve(seen);
    };
    request.onerror = () => reject(new Error("The relay did not answer"));
    request.send(JSON.stringify({ prompt, model: "haiku", priority: "interactive" }));
  });
  return ask("hello", false).then(async (answer) => ({ answer, cancelled: await ask("hang", true) }));
}

// First, because this loads Expo, which replaces React Native's URL. With React Native's
// own, expo-file-system drops every part of a path after the first.
registerRootComponent(() => <Text>Checking…</Text>);
check().catch((error: unknown) => {
  const file = new File(Paths.document, "out", "done");
  file.create({ overwrite: true, intermediates: true });
  file.write(JSON.stringify({ failed: String(error) }));
});

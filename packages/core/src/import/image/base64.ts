/** Part of every runtime the core targets, but of no plain ECMAScript type library. */
const { atob, btoa } = globalThis as unknown as Record<"atob" | "btoa", (text: string) => string>;

/** Few enough that they can be passed as arguments. */
const BATCH = 8192;

export function toBase64(bytes: Uint8Array): string {
  let characters = "";
  for (let i = 0; i < bytes.length; i += BATCH) characters += String.fromCharCode(...bytes.subarray(i, i + BATCH));
  return btoa(characters);
}

/** Undefined when the text is not base64. */
export function fromBase64(text: string): Uint8Array | undefined {
  try {
    // Files with the wrong number of signs at the end are common, and none are needed.
    return Uint8Array.from(atob(text.replace(/[\s=]+$/, "")), (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

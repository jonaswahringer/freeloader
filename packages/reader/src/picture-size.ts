import type { Picture } from "@freeloader/core";

/** How large a picture is drawn: it grows with the text and shrinks to fit. */
export function pictureSize(
  { width, height }: Pick<Picture, "width" | "height">,
  textSize: number,
  largest: { width: number; height?: number },
): { width: number; height: number } {
  const scale = Math.min(textSize, largest.width / width, (largest.height ?? Infinity) / height);
  return { width: width * scale, height: height * scale };
}

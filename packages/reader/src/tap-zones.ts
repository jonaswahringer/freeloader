export type TapAction = "back" | "menu" | "forward";

/** The page is three columns: turn back, menu, turn forward. */
export function tapAction(x: number, width: number): TapAction {
  if (x < width / 3) return "back";
  return x < (width * 2) / 3 ? "menu" : "forward";
}

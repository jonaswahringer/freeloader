/** What the menu bar offers for a window. The menus themselves are native; this decides what is in them. */
export type CommandId =
  | "smallerText" | "biggerText" | "actualSize" | "toggleSidebar" | "toggleReactText"
  | "nextChapter" | "previousChapter" | "firstChapter" | "lastChapter";

export interface Command {
  /** "-" is a separator. */
  id: CommandId | "-";
  menu: "File" | "View" | "Go";
  title: string;
  key: string;
  modifiers: readonly ("command" | "option" | "shift" | "control")[];
  enabled: boolean;
  checked: boolean;
}

export interface WindowState {
  /** Null while no book is open. */
  book: { chapter: number; chapterCount: number } | null;
  textSize: { value: number; smallest: number; largest: number; standard: number };
  sidebar: boolean;
  /** Text drawn by React Native instead of the native text view, to compare the two. */
  reactText: boolean;
}

export function commandsFor({ book, textSize, sidebar, reactText }: WindowState): Command[] {
  const open = book !== null;
  const command = (menu: Command["menu"], id: CommandId, title: string, key: string, enabled: boolean, more: Partial<Command> = {}): Command =>
    ({ id, menu, title, key, modifiers: ["command"], enabled, checked: false, ...more });
  const separator = (menu: Command["menu"]): Command => ({ ...command(menu, "actualSize", "", "", true), id: "-" });
  const hasPrevious = open && book.chapter > 0;
  const hasNext = open && book.chapter < book.chapterCount - 1;
  return [
    command("View", "toggleSidebar", sidebar ? "Hide Chapters" : "Show Chapters", "s", open, { modifiers: ["command", "control"] }),
    separator("View"),
    command("View", "actualSize", "Actual Size", "0", open && textSize.value !== textSize.standard),
    command("View", "biggerText", "Bigger Text", "+", open && textSize.value < textSize.largest),
    command("View", "smallerText", "Smaller Text", "-", open && textSize.value > textSize.smallest),
    separator("View"),
    command("View", "toggleReactText", "Draw Text with React Native", "r", open, { modifiers: ["command", "option"], checked: reactText }),
    separator("View"),
    command("Go", "nextChapter", "Next Chapter", "]", hasNext),
    command("Go", "previousChapter", "Previous Chapter", "[", hasPrevious),
    separator("Go"),
    command("Go", "firstChapter", "First Chapter", "", hasPrevious),
    command("Go", "lastChapter", "Last Chapter", "", hasNext),
  ];
}

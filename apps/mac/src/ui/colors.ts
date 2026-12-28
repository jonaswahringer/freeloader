import { PlatformColor } from "react-native";

/** The system's own colours. They follow dark mode and the accent colour by themselves. */
export const colors = {
  text: PlatformColor("labelColor"),
  secondary: PlatformColor("secondaryLabelColor"),
  page: PlatformColor("textBackgroundColor"),
  sidebar: PlatformColor("windowBackgroundColor"),
  line: PlatformColor("separatorColor"),
  accent: PlatformColor("controlAccentColor"),
  selected: PlatformColor("selectedContentBackgroundColor"),
  onSelected: PlatformColor("alternateSelectedControlTextColor"),
} as const;

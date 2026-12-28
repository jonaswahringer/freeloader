import { useEffect, useMemo } from "react";
import { Button, StyleSheet, Text, View } from "react-native";
import { macShell, useMenuCommands } from "../../modules/mac-shell/index.ts";
import type { DocumentState } from "../document/useDocument.ts";
import { TEXT_SIZES } from "../reading/styled-text.ts";
import { commandsFor } from "../shell/commands.ts";
import { colors } from "./colors.ts";

interface Props {
  windowId: number;
  document: Exclude<DocumentState, { status: "open" }>;
}

export function StartScreen({ windowId, document }: Props) {
  const problem = document.status === "empty" ? document.problem : undefined;
  useEffect(() => {
    if (document.status === "empty") void macShell.setDocument(windowId, null, "Freeloader Test");
  }, [windowId, document.status]);
  // The commands are listed but greyed out.
  const commands = useMemo(() => commandsFor({ book: null, textSize: { ...TEXT_SIZES, value: TEXT_SIZES.standard }, sidebar: true, reactText: false }), []);
  useMenuCommands(windowId, commands, () => {});

  if (document.status === "opening") return <View style={styles.center}><Text style={styles.hint}>Opening {document.name}…</Text></View>;
  return (
    <View style={styles.center}>
      <Text style={styles.title}>Open a book</Text>
      <Text style={styles.hint}>Drop a PDF, Markdown or HTML file here, or choose one.</Text>
      <Button title="Open…" onPress={() => void macShell.chooseFiles()} />
      {problem !== undefined && <Text style={styles.problem}>{problem}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  title: { fontSize: 22, fontWeight: "600", color: colors.text },
  hint: { fontSize: 13, color: colors.secondary },
  problem: { fontSize: 13, color: colors.text, marginTop: 12 },
});

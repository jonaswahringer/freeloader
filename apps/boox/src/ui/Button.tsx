import { Pressable, StyleSheet, Text } from "react-native";
import { BLACK, TOUCH, WHITE } from "./theme.ts";

interface Props {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

/** Shows no pressed state: on e-ink that would be two more screen updates per tap. */
export function Button({ label, onPress, disabled = false }: Props) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}>
      <Text allowFontScaling={false} numberOfLines={1} style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: TOUCH, height: TOUCH, paddingHorizontal: 14, alignItems: "center", justifyContent: "center",
    borderWidth: 1.5, borderColor: BLACK, borderRadius: 4, backgroundColor: WHITE,
  },
  disabled: { borderStyle: "dashed" },
  label: { fontSize: 17, fontWeight: "bold", color: BLACK },
});

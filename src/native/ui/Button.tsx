import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { colors, fonts, radius } from "../theme";

const VARIANTS = {
  primary: { background: colors.leaf, edge: colors.forest, ink: colors.white },
  sun: { background: colors.sun, edge: "#D2951A", ink: colors.ink },
  quiet: { background: colors.card, edge: colors.line, ink: colors.forest },
  danger: { background: colors.dangerSoft, edge: "#EDBDB6", ink: colors.danger },
} as const;

type ButtonProps = {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: keyof typeof VARIANTS;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** A chunky button that sinks onto its bottom edge when pressed. */
export function Button({ label, onPress, icon, variant = "primary", loading, disabled, style }: ButtonProps) {
  const look = VARIANTS[variant];
  const inactive = Boolean(disabled || loading);

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: look.background, borderColor: look.edge },
        pressed && styles.pressed,
        inactive && styles.inactive,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.ink} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={20} color={look.ink} /> : null}
          <Text style={[styles.label, { color: look.ink }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.medium,
    borderWidth: 1.5,
    borderBottomWidth: 5,
  },
  pressed: { transform: [{ translateY: 3 }], borderBottomWidth: 2, marginBottom: 3 },
  inactive: { opacity: 0.6 },
  label: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, textAlign: "center", flexShrink: 1 },
});

import { StyleSheet, View } from "react-native";
import { colors, radius } from "../theme";

type ProgressBarProps = { percent: number; color?: string; track?: string; label: string };

export function ProgressBar({ percent, color = colors.leaf, track = colors.leafSoft, label }: ProgressBarProps) {
  const value = Math.round(Math.max(0, Math.min(100, percent)));
  return (
    <View
      style={[styles.track, { backgroundColor: track }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: value }}
    >
      <View style={[styles.fill, { width: `${value}%`, backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 14, borderRadius: radius.pill, overflow: "hidden" },
  fill: { height: "100%", borderRadius: radius.pill },
});

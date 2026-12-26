import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { colors, fonts } from "../theme";

type WordmarkProps = { size: number; color?: string };

/** "binGo", with the o as a bingo ball that grew a leaf. */
export function Wordmark({ size, color = colors.forest }: WordmarkProps) {
  const ball = size * 0.62;
  return (
    <View style={styles.row} accessible accessibilityRole="header" accessibilityLabel="binGo">
      <Text style={[styles.letters, { fontSize: size, lineHeight: size * 1.2, color }]} allowFontScaling={false}>
        binG
      </Text>
      <View style={{ marginTop: size * 0.2, marginLeft: size * 0.02 }}>
        <Svg width={ball} height={ball} viewBox="0 0 60 60">
          <Circle cx={30} cy={30} r={29} fill={colors.sun} />
          <Circle cx={30} cy={30} r={18.500} fill={colors.white} />
          <Path d="M20 39 Q17 21 41 20 Q42 43 20 39 Z" fill={colors.leaf} />
          <Path d="M19 42 Q25 32 34 27" stroke={colors.white} strokeWidth={2.500} strokeLinecap="round" fill="none" />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  letters: { fontFamily: fonts.display },
});

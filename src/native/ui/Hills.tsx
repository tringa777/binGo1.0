import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

type HillsProps = { height: number; sun?: boolean };

/** Rolling hills along the bottom of whatever contains it. */
export function Hills({ height, sun = false }: HillsProps) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {sun ? <View style={[styles.sun, { bottom: height * 0.55 }]} /> : null}
      <View style={[styles.hills, { height }]}>
        <Svg width="100%" height="100%" viewBox="0 0 400 160" preserveAspectRatio="xMidYMax slice">
          <Path d="M0 92 Q80 36 178 84 T400 62 V160 H0 Z" fill="#A6D3A0" />
          <Path d="M0 122 Q110 70 220 112 T400 100 V160 H0 Z" fill="#57B26A" />
          <Path d="M0 146 Q130 108 262 138 T400 134 V160 H0 Z" fill="#1F7A4D" />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hills: { position: "absolute", left: 0, right: 0, bottom: 0 },
  sun: { position: "absolute", right: "11%", width: 56, height: 56, borderRadius: 28, backgroundColor: "#F7BC3B" },
});

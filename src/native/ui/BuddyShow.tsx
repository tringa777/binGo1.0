import { useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { BinBuddy } from "./BinBuddy";
import { useReducedMotion } from "./useReducedMotion";

const useNativeDriver = Platform.OS !== "web";

const ITEMS = [
  {
    key: "bottle",
    from: -0.62,
    art: (
      <>
        <Rect x={16} y={2} width={8} height={7} rx={2} fill="#EE6C4D" />
        <Path d="M15 9 H25 V14 Q31 17 31 24 V35 Q31 39 27 39 H13 Q9 39 9 35 V24 Q9 17 15 14 Z" fill="#7CC4DC" />
        <Rect x={9} y={24} width={22} height={8} fill="#FFFFFF" />
      </>
    ),
  },
  {
    key: "can",
    from: 0.62,
    art: (
      <>
        <Rect x={9} y={4} width={22} height={32} rx={5} fill="#EE6C4D" />
        <Rect x={11} y={2} width={18} height={5} rx={2.500} fill="#C9CEC8" />
        <Rect x={11} y={33} width={18} height={5} rx={2.500} fill="#C9CEC8" />
        <Path d="M9 25 L31 13 V20 L9 32 Z" fill="#FFFFFF" />
      </>
    ),
  },
  {
    key: "paper",
    from: -0.4,
    art: (
      <>
        <Path d="M8 3 H25 L32 10 V37 H8 Z" fill="#FFFFFF" stroke="#D9CDB0" strokeWidth={1.500} />
        <Path d="M25 3 V10 H32 Z" fill="#F7BC3B" />
        <Path d="M13 17 H27 M13 23 H27 M13 29 H21" stroke="#B8AD92" strokeWidth={2.500} strokeLinecap="round" />
      </>
    ),
  },
] as const;

const CYCLE_MS = 1700;

/** The mascot catching a bottle, a can and a sheet of paper, one after another. */
export function BuddyShow({ size }: { size: number }) {
  const reduced = useReducedMotion();
  const [toss] = useState(() => new Animated.Value(0));
  const [itemIndex, setItemIndex] = useState(0);

  useEffect(() => {
    if (reduced !== false) return;
    let running = true;

    const play = (index: number) => {
      if (!running) return;
      setItemIndex(index);
      toss.setValue(0);
      Animated.timing(toss, {
        toValue: 1,
        duration: CYCLE_MS,
        easing: Easing.linear,
        useNativeDriver,
      }).start(({ finished }) => {
        if (finished) play((index + 1) % ITEMS.length);
      });
    };

    play(0);
    return () => {
      running = false;
      toss.stopAnimation();
    };
  }, [reduced, toss]);

  if (reduced !== false) return <BinBuddy size={size} />;

  const item = ITEMS[itemIndex];
  const itemSize = size * 0.26;
  const height = size * 1.1;
  const at = (inputRange: number[], outputRange: number[] | string[]) =>
    toss.interpolate({ inputRange, outputRange: outputRange as number[] });

  const lid = {
    transform: [
      { translateY: at([0, 0.14, 0.24, 0.56, 0.64, 1], [0, 0, -size * 0.1, -size * 0.1, 0, 0]) },
      {
        rotate: at(
          [0, 0.14, 0.24, 0.56, 0.64, 1],
          ["0deg", "0deg", "-20deg", "-20deg", "0deg", "0deg"],
        ),
      },
    ],
  };
  const squash = {
    transform: [
      { scaleX: at([0, 0.6, 0.68, 0.78, 1], [1, 1, 1.07, 1, 1]) },
      { scaleY: at([0, 0.6, 0.68, 0.78, 1], [1, 1, 0.93, 1, 1]) },
    ],
  };
  const flight = {
    opacity: at([0, 0.08, 0.5, 0.56, 1], [0, 1, 1, 0, 0]),
    transform: [
      { translateX: at([0, 0.56, 1], [size * item.from, 0, 0]) },
      {
        translateY: at(
          [0, 0.14, 0.28, 0.42, 0.56, 1],
          [size * 0.08, -size * 0.19, -size * 0.25, -size * 0.06, size * 0.3, size * 0.3],
        ),
      },
      { rotate: at([0, 0.56, 1], ["-80deg", "15deg", "15deg"]) },
    ],
  };

  return (
    <View style={{ width: size, height }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.item, { left: (size - itemSize) / 2, top: 0 }, flight]}>
        <Svg width={itemSize} height={itemSize} viewBox="0 0 40 40">
          {item.art}
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.fromFeet, squash]}>
        <BinBuddy size={size} part="body" />
        <Animated.View style={[StyleSheet.absoluteFill, styles.fromHinge, lid]}>
          <BinBuddy size={size} part="lid" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { position: "absolute" },
  fromFeet: { transformOrigin: "50% 95%" },
  fromHinge: { transformOrigin: "18% 32%" },
});

import { useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet } from "react-native";
import { colors } from "../theme";
import { BinBuddy } from "./BinBuddy";
import { Hills } from "./Hills";
import { useReducedMotion } from "./useReducedMotion";
import { Wordmark } from "./Wordmark";

const useNativeDriver = Platform.OS !== "web";
const BUDDY = 170;

/**
 * The logo at launch: the mascot drops in, tips its lid, the name pops up,
 * and the whole thing fades to the app underneath.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const reduced = useReducedMotion();
  const [drop] = useState(() => new Animated.Value(0));
  const [lid] = useState(() => new Animated.Value(0));
  const [name] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reduced === null) return;
    if (reduced) {
      drop.setValue(1);
      name.setValue(1);
    }
    const leave = Animated.timing(fade, { toValue: 0, duration: 260, delay: 420, useNativeDriver });
    const show = Animated.sequence([
      Animated.spring(drop, { toValue: 1, friction: 5, tension: 60, useNativeDriver }),
      Animated.parallel([
        Animated.sequence([
          Animated.timing(lid, { toValue: 1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver }),
          Animated.spring(lid, { toValue: 0, friction: 4, useNativeDriver }),
        ]),
        Animated.spring(name, { toValue: 1, friction: 5, useNativeDriver }),
      ]),
    ]);

    const animation = reduced ? leave : Animated.sequence([show, leave]);
    animation.start(({ finished }) => {
      if (finished) onDone();
    });
    return () => animation.stop();
  }, [drop, fade, lid, name, onDone, reduced]);

  const dropStyle = {
    transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-420, 0] }) }],
  };
  const lidStyle = {
    transform: [
      { translateY: lid.interpolate({ inputRange: [0, 1], outputRange: [0, -BUDDY * 0.09] }) },
      { rotate: lid.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-18deg"] }) },
    ],
  };
  const nameStyle = { opacity: name.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: "clamp" }), transform: [{ scale: name }] };

  return (
    <Animated.View style={[styles.screen, { opacity: fade }]}>
      <Hills height={230} sun />
      <Animated.View style={[{ width: BUDDY, height: BUDDY * 1.1 }, dropStyle]}>
        <BinBuddy size={BUDDY} part="body" />
        <Animated.View style={[StyleSheet.absoluteFill, styles.hinge, lidStyle]}>
          <BinBuddy size={BUDDY} part="lid" />
        </Animated.View>
      </Animated.View>
      <Animated.View style={nameStyle}>
        <Wordmark size={68} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingBottom: 120,
    backgroundColor: colors.paper,
    overflow: "hidden",
  },
  hinge: { transformOrigin: "18% 32%" },
});

import { View } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

export type BuddyMood = "happy" | "okay" | "full";

type BinBuddyProps = {
  size: number;
  body?: string;
  shade?: string;
  mood?: BuddyMood;
  /** The welcome animation draws the lid as its own moving layer. */
  part?: "all" | "body" | "lid";
};

const FACE = "#17352A";
const MOUTHS: Record<BuddyMood, string> = {
  happy: "M84 142 Q100 164 116 142 Z",
  okay: "M87 149 H113",
  full: "M86 155 Q100 139 114 155",
};

/** binGo's mascot, a bin with a sprout on its lid. Drawn on a 200 x 220 grid. */
export function BinBuddy({
  size,
  body = "#57B26A",
  shade = "#1F7A4D",
  mood = "happy",
  part = "all",
}: BinBuddyProps) {
  return (
    // The View keeps it in front of the hills on web, where a bare svg would sit behind them.
    <View>
      <Svg width={size} height={size * 1.1} viewBox="0 0 200 220">
        {part !== "lid" ? (
          <G>
            <Ellipse cx={100} cy={211} rx={58} ry={7} fill={FACE} opacity={0.14} />
            <Rect x={64} y={190} width={20} height={20} rx={9} fill={shade} />
            <Rect x={116} y={190} width={20} height={20} rx={9} fill={shade} />
            <Path d="M42 82 H158 L148 184 Q146 200 130 200 H70 Q54 200 52 184 Z" fill={body} />
            <Path d="M42 82 H158 L156.500 97 H43.500 Z" fill={shade} opacity={0.45} />
            <Path d="M58 108 L64 180" stroke="#FFFFFF" strokeWidth={7} strokeLinecap="round" opacity={0.35} />
            <Circle cx={78} cy={124} r={12} fill="#FFFFFF" />
            <Circle cx={122} cy={124} r={12} fill="#FFFFFF" />
            <Circle cx={80} cy={125} r={6.500} fill={FACE} />
            <Circle cx={120} cy={125} r={6.500} fill={FACE} />
            <Circle cx={82.500} cy={122.500} r={2.200} fill="#FFFFFF" />
            <Circle cx={122.500} cy={122.500} r={2.200} fill="#FFFFFF" />
            <Ellipse cx={65} cy={143} rx={8} ry={5} fill="#F7A58E" opacity={0.85} />
            <Ellipse cx={135} cy={143} rx={8} ry={5} fill="#F7A58E" opacity={0.85} />
            <Path
              d={MOUTHS[mood]}
              fill={mood === "happy" ? FACE : "none"}
              stroke={FACE}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </G>
        ) : null}
        {part !== "body" ? (
          <G>
            <Path d="M100 58 Q99 44 102 32" stroke={shade} strokeWidth={6} strokeLinecap="round" fill="none" />
            <Path d="M101 38 Q74 40 68 14 Q97 10 101 38 Z" fill={body} />
            <Path d="M102 33 Q104 6 134 6 Q133 34 102 33 Z" fill="#A6D86B" />
            <Rect x={34} y={56} width={132} height={24} rx={12} fill={shade} />
            <Rect x={46} y={61} width={62} height={6} rx={3} fill="#FFFFFF" opacity={0.3} />
          </G>
        ) : null}
      </Svg>
    </View>
  );
}

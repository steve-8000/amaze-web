import Svg, { Circle, Path } from "react-native-svg";

interface PaseoLogoProps {
  size?: number;
  color?: string;
}

export function PaseoLogo({ size = 64, color = "currentColor" }: PaseoLogoProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <Circle cx="32" cy="32" r="26" stroke={color} strokeOpacity={0.18} strokeWidth={4} />
      <Path
        d="M20 43.5L32 18l12 25.5"
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={5}
      />
      <Path d="M25.25 33H38.75" stroke={color} strokeLinecap="round" strokeWidth={5} />
      <Path
        d="M46 15l1.5 3.5L51 20l-3.5 1.5L46 25l-1.5-3.5L41 20l3.5-1.5L46 15Z"
        fill={color}
      />
    </Svg>
  );
}

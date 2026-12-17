import type { UiWeatherCondition } from '@bibubots/shared';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

/** Line weather icons (paths adapted from Lucide, ISC) built from layers that move a little: rays sway, clouds drift, drops fall. */

const SUN_RAYS = ['M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'];
const PARTLY_RAYS = ['M12 2v2', 'm4.93 4.93 1.41 1.41', 'M20 12h2', 'm19.07 4.93-1.41 1.41'];
const CLOUD = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z';
const CLOUD_OPEN = 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242';
const CLOUD_BOLT = 'M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973';

type Layer = { kind: 'static' | 'sway' | 'drift' | 'fall' | 'flash' | 'tilt'; paths: string[]; circles?: [number, number, number][]; bold?: boolean };

const LAYERS: Record<UiWeatherCondition, Layer[]> = {
  clear: [
    { kind: 'static', paths: [], circles: [[12, 12, 4]] },
    { kind: 'sway', paths: SUN_RAYS },
  ],
  'clear-night': [
    { kind: 'tilt', paths: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'] },
    { kind: 'flash', paths: ['M19 3v2', 'M18 4h2'] },
  ],
  'partly-cloudy': [
    { kind: 'sway', paths: PARTLY_RAYS },
    { kind: 'static', paths: ['M15.947 12.65a4 4 0 0 0-5.925-4.128'] },
    { kind: 'drift', paths: ['M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z'] },
  ],
  cloudy: [{ kind: 'drift', paths: [CLOUD] }],
  fog: [
    { kind: 'static', paths: [CLOUD_OPEN] },
    { kind: 'drift', paths: ['M16 17H7', 'M17 21H9'] },
  ],
  drizzle: [
    { kind: 'static', paths: [CLOUD_OPEN] },
    { kind: 'fall', paths: ['M8 19v1', 'M8 14v1', 'M16 19v1', 'M16 14v1', 'M12 21v1', 'M12 16v1'] },
  ],
  rain: [
    { kind: 'static', paths: [CLOUD_OPEN] },
    { kind: 'fall', paths: ['M16 14v6', 'M8 14v6', 'M12 16v6'] },
  ],
  thunder: [
    { kind: 'static', paths: [CLOUD_BOLT] },
    { kind: 'flash', paths: ['m13 12-3 5h4l-3 5'] },
  ],
  snow: [
    { kind: 'static', paths: [CLOUD_OPEN] },
    { kind: 'fall', paths: ['M8 15h.01', 'M8 19h.01', 'M12 17h.01', 'M12 21h.01', 'M16 15h.01', 'M16 19h.01'], bold: true },
  ],
  sleet: [
    { kind: 'static', paths: [CLOUD_OPEN] },
    { kind: 'fall', paths: ['M8 14v3', 'M16 14v3', 'M12 17h.01', 'M8 21h.01', 'M16 21h.01'] },
  ],
  wind: [{ kind: 'drift', paths: ['M12.8 19.6A2 2 0 1 0 14 16H2', 'M17.5 8a2.5 2.5 0 1 1 2 4H2', 'M9.8 4.4A2 2 0 1 1 11 8H2'] }],
};

function LayerSvg({ layer, size, color, strokeWidth }: { layer: Layer; size: number; color: string; strokeWidth: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={layer.bold ? strokeWidth * 1.8 : strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {layer.paths.map((d, i) => (
        <Path key={i} d={d} />
      ))}
      {layer.circles?.map(([cx, cy, r], i) => (
        <Circle key={`c${i}`} cx={cx} cy={cy} r={r} />
      ))}
    </Svg>
  );
}

function Moving({ kind, t, flash, k, children }: { kind: Layer['kind']; t: SharedValue<number>; flash: SharedValue<number>; k: number; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    const v = t.get();
    switch (kind) {
      case 'sway':
        return { transform: [{ rotate: `${v * 18}deg` }] };
      case 'tilt':
        return { transform: [{ rotate: `${(v - 0.5) * 10}deg` }] };
      case 'drift':
        return { transform: [{ translateX: (v - 0.5) * 1.6 * k }] };
      case 'fall':
        return { transform: [{ translateY: v * 1.4 * k }], opacity: 1 - v * 0.35 };
      case 'flash':
        return { opacity: flash.get() };
      default:
        return {};
    }
  });
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

export function WeatherIcon({ condition, size = 48, color, animated = true, strokeWidth = 1.6 }: { condition: UiWeatherCondition; size?: number; color: string; animated?: boolean; strokeWidth?: number }) {
  const reduced = useReducedMotion();
  const move = animated && !reduced;
  const t = useSharedValue(0.5);
  const flash = useSharedValue(1);
  useEffect(() => {
    if (!move) {
      t.set(0.5);
      flash.set(1);
      return;
    }
    t.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.quad) }), -1, true));
    flash.set(withRepeat(withSequence(withDelay(2200, withTiming(0.25, { duration: 90 })), withTiming(1, { duration: 160, easing: Easing.out(Easing.quad) })), -1, false));
    return () => {
      cancelAnimation(t);
      cancelAnimation(flash);
    };
  }, [move, t, flash]);
  const layers = LAYERS[condition] ?? LAYERS.cloudy;
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {layers.map((layer, i) => {
        const svg = <LayerSvg layer={layer} size={size} color={color} strokeWidth={strokeWidth} />;
        return move && layer.kind !== 'static' ? (
          <Moving key={i} kind={layer.kind} t={t} flash={flash} k={size / 24}>
            {svg}
          </Moving>
        ) : (
          <View key={i} style={StyleSheet.absoluteFill}>
            {svg}
          </View>
        );
      })}
    </View>
  );
}

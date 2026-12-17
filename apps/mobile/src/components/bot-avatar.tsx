import { type AvatarAnim, type AvatarNode, renderAvatar } from '@bibubots/avatar';
import type { AvatarState, BotAppearance } from '@bibubots/shared';
import { memo, type ReactNode, useEffect, useId, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { useColors } from '@/lib/theme';

const BLEED = 0.12;
const BLEED_VIEWBOX = `${-BLEED * 100} ${-BLEED * 100} ${100 + 2 * BLEED * 100} ${100 + 2 * BLEED * 100}`;
const ease = Easing.inOut(Easing.quad);
const rand = (a: number, b: number) => Math.round(a + Math.random() * (b - a));

function SvgNode({ node }: { node: AvatarNode }) {
  const { text, fontWeight, ...rest } = node.attrs;
  const props = rest as object;
  switch (node.kind) {
    case 'circle':
      return <Circle {...props} />;
    case 'ellipse':
      return <Ellipse {...props} />;
    case 'rect':
      return <Rect {...props} />;
    case 'path':
      return <Path {...props} />;
    case 'text':
      return (
        <SvgText {...props} fontWeight={fontWeight === undefined ? undefined : String(fontWeight) as '700'}>
          {String(text ?? '')}
        </SvgText>
      );
  }
}

/** One layer whose content moves according to an avatar animation hint. */
function AnimLayer({ anim, size, origin, active, children, style }: { anim: AvatarAnim; size: number; origin: string; active: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(t);
    t.set(0);
    if (!active) return;
    switch (anim) {
      case 'blink':
        t.set(
          withDelay(
            rand(400, 2400),
            withRepeat(withSequence(withTiming(1, { duration: 80 }), withTiming(0, { duration: 120 }), withDelay(rand(2800, 4600), withTiming(0, { duration: 1 }))), -1),
          ),
        );
        break;
      case 'look':
        t.set(withRepeat(withSequence(withTiming(1, { duration: 650, easing: ease }), withDelay(250, withTiming(-1, { duration: 650, easing: ease })), withDelay(250, withTiming(-1, { duration: 1 }))), -1));
        break;
      case 'bob':
      case 'pulse':
        t.set(withRepeat(withTiming(1, { duration: 800, easing: ease }), -1, true));
        break;
      case 'pop':
        t.set(withSequence(withTiming(1, { duration: 140, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 180, easing: Easing.out(Easing.quad) })));
        break;
      case 'float':
        t.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false));
        break;
      default:
        break;
    }
    return () => cancelAnimation(t);
  }, [anim, active, t]);

  const animated = useAnimatedStyle(() => {
    const v = t.get();
    switch (anim) {
      case 'blink':
        return { transform: [{ scaleY: 1 - 0.88 * v }] };
      case 'look':
        return { transform: [{ translateX: v * size * 0.045 }] };
      case 'bob':
        return { transform: [{ translateY: -v * size * 0.035 }] };
      case 'pulse':
        return { opacity: 1 - 0.6 * v };
      case 'pop':
        return { transform: [{ translateY: -v * size * 0.06 }, { scale: 1 + 0.06 * v }] };
      case 'float':
        return { opacity: v < 0.15 ? v / 0.15 : 1 - (v - 0.15) / 0.85, transform: [{ translateY: -v * size * 0.12 }] };
      default:
        return {};
    }
  });
  return <Animated.View style={[style, { transformOrigin: origin }, animated]}>{children}</Animated.View>;
}

function centerOf(nodes: AvatarNode[]): string {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const node of nodes) {
    const a = node.attrs;
    if (typeof a.cx === 'number' && typeof a.cy === 'number') {
      sx += a.cx;
      sy += a.cy;
    } else if (typeof a.x === 'number' && typeof a.y === 'number' && typeof a.width === 'number' && typeof a.height === 'number') {
      sx += a.x + a.width / 2;
      sy += a.y + a.height / 2;
    } else if (typeof a.x === 'number' && typeof a.y === 'number') {
      sx += a.x;
      sy += a.y;
    } else if (typeof a.d === 'string') {
      const m = /M\s*([\d.-]+)[\s,]+([\d.-]+)/.exec(a.d);
      if (!m) continue;
      sx += Number(m[1]) + 5;
      sy += Number(m[2]);
    } else continue;
    n++;
  }
  return n ? `${(sx / n).toFixed(1)}% ${(sy / n).toFixed(1)}%` : '50% 50%';
}

export interface BotAvatarProps {
  appearance: Partial<BotAppearance> | undefined;
  state?: AvatarState;
  size?: number;
  /** Disable all motion (e.g. tiny previews). Reduce-motion is always respected. */
  animated?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const BotAvatar = memo(function BotAvatar({ appearance, state = 'idle', size = 44, animated = true, style }: BotAvatarProps) {
  const c = useColors();
  const reduced = useReducedMotion();
  const active = animated && !reduced;
  const clipId = `clip${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const r = useMemo(() => renderAvatar(appearance, state, c.text), [appearance, state, c.text]);

  const layers = useMemo(() => {
    const body = r.nodes.filter((n) => n.role === 'body');
    const pattern = r.nodes.filter((n) => n.role === 'pattern');
    const eyes = r.nodes.filter((n) => n.role === 'eye');
    const still = r.nodes.filter((n) => (n.role === 'mouth' || n.role === 'accessory' || n.role === 'fx') && (!n.anim || n.anim === 'none'));
    const moving = r.nodes.filter((n) => (n.role === 'accessory' || n.role === 'fx') && n.anim && n.anim !== 'none');
    const eyeAnim: AvatarAnim = eyes.find((e) => e.anim && e.anim !== 'none')?.anim ?? 'none';
    const bodyAnim: AvatarAnim = body[0]?.anim ?? 'none';
    return { body, pattern, eyes, still, moving, eyeAnim, bodyAnim, eyeOrigin: centerOf(eyes) };
  }, [r]);

  // The canvas bleeds 12 % past the box so accessories at the edge (crown tips, antenna ball) and
  // animated parts are never cut by the SVG viewport; the drawing keeps its size and position.
  const bleed = size * BLEED;
  const svg = (children: ReactNode) => (
    <Svg width={size + 2 * bleed} height={size + 2 * bleed} viewBox={BLEED_VIEWBOX} style={{ position: 'absolute', left: -bleed, top: -bleed }}>
      {children}
    </Svg>
  );

  return (
    <View style={[{ width: size, height: size }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <AnimLayer anim={layers.bodyAnim} size={size} origin="50% 90%" active={active} style={StyleSheet.absoluteFill}>
        {svg(
          <>
            {layers.pattern.length > 0 ? (
              <Defs>
                <ClipPath id={clipId}>
                  <Path d={r.bodyPath} />
                </ClipPath>
              </Defs>
            ) : null}
            {layers.body.map((n, i) => (
              <SvgNode key={`b${i}`} node={n} />
            ))}
            {layers.pattern.length > 0 ? (
              <G clipPath={`url(#${clipId})`}>
                {layers.pattern.map((n, i) => (
                  <SvgNode key={`p${i}`} node={n} />
                ))}
              </G>
            ) : null}
          </>,
        )}
        <AnimLayer anim={layers.eyeAnim} size={size} origin={layers.eyeOrigin} active={active} style={StyleSheet.absoluteFill}>
          {svg(layers.eyes.map((n, i) => <SvgNode key={`e${i}`} node={n} />))}
        </AnimLayer>
        {layers.still.length > 0 ? svg(layers.still.map((n, i) => <SvgNode key={`s${i}`} node={n} />)) : null}
        {layers.moving.map((n, i) => (
          <AnimLayer key={`m${i}`} anim={n.anim ?? 'none'} size={size} origin={centerOf([n])} active={active} style={StyleSheet.absoluteFill}>
            {svg(<SvgNode node={n} />)}
          </AnimLayer>
        ))}
      </AnimLayer>
    </View>
  );
});

/** Two overlapping avatars for group chats. */
export function GroupAvatar({ appearances, size = 52 }: { appearances: (Partial<BotAppearance> | undefined)[]; size?: number }) {
  const c = useColors();
  const [a, b] = appearances;
  const small = Math.round(size * 0.68);
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ position: 'absolute', left: 0, top: 0 }}>
        <BotAvatar appearance={a} size={small} animated={false} />
      </View>
      {b ? (
        <View style={{ position: 'absolute', right: 0, bottom: 0, borderRadius: small, backgroundColor: c.bg, padding: 2 }}>
          <BotAvatar appearance={b} size={small - 4} animated={false} />
        </View>
      ) : null}
    </View>
  );
}

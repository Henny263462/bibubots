import { useColorScheme } from 'react-native';
import { Easing } from 'react-native-reanimated';
import { create } from 'zustand';

/** Monochrome design tokens, exactly as in docs/spec.md §8. */
export const palette = {
  light: {
    bg: '#FFFFFF',
    surface: '#F7F7F7',
    surface2: '#EFEFEF',
    text: '#0A0A0A',
    muted: '#6B6B6B',
    line: '#E6E6E6',
    accent: '#0A0A0A',
    onAccent: '#FFFFFF',
    scrim: 'rgba(0,0,0,0.28)',
  },
  dark: {
    bg: '#0A0A0A',
    surface: '#141414',
    surface2: '#1C1C1C',
    text: '#FAFAFA',
    muted: '#8F8F8F',
    line: '#262626',
    accent: '#FAFAFA',
    onAccent: '#0A0A0A',
    scrim: 'rgba(0,0,0,0.55)',
  },
} as const;

export const status = {
  success: '#12A150',
  warning: '#F5A524',
  danger: '#E5484D',
} as const;

export type Scheme = keyof typeof palette;
export type Colors = { [K in keyof (typeof palette)['light']]: string } & typeof status;

export const radius = { composer: 24, card: 16, chip: 999, bubble: 20, sm: 10 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const font = { base: 16, small: 14, tiny: 12, title: 20, large: 30 } as const;
/** Motion: 120–180 ms, one ease-out curve (fast start, soft landing), springs without overshoot; `pop` overshoots slightly. */
export const motion = {
  fast: 120,
  base: 160,
  slow: 180,
  ease: Easing.bezier(0.2, 0.8, 0.2, 1),
  spring: { damping: 30, stiffness: 380, mass: 1, overshootClamping: true },
  pop: { damping: 13, stiffness: 320, mass: 0.8 },
} as const;

export type ThemePref = 'light' | 'dark' | 'system';

/** Local theme preference (mirrors user settings; applied instantly without flashing). */
export const useThemePref = create<{ pref: ThemePref; setPref: (p: ThemePref) => void }>((set) => ({
  pref: 'system',
  setPref: (pref) => set({ pref }),
}));

export function useScheme(): Scheme {
  const system = useColorScheme();
  const pref = useThemePref((s) => s.pref);
  if (pref === 'light' || pref === 'dark') return pref;
  return system === 'dark' ? 'dark' : 'light';
}

export function useColors(): Colors {
  const scheme = useScheme();
  return { ...palette[scheme], ...status };
}

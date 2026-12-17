import { harnessLogo } from '@bibubots/shared';
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { useColors } from '@/lib/theme';

/**
 * Provider logo of a harness (LobeHub Icons). Mono logos take `color` (default: theme text color);
 * colored ones render as shipped. Unknown harnesses render nothing (or an empty box with `keepSpace`).
 */
export const HarnessLogo = memo(function HarnessLogo({ harnessId, size = 16, color, keepSpace }: { harnessId: string | undefined; size?: number; color?: string; keepSpace?: boolean }) {
  const c = useColors();
  const logo = harnessId ? harnessLogo(harnessId) : null;
  const fg = color ?? c.text;
  const xml = useMemo(() => {
    if (!logo) return null;
    if (!logo.mono) return logo.svg;
    const tinted = logo.svg.replace(/currentColor/g, fg);
    // Mono logos without a root fill would default to black.
    return /<svg[^>]*\sfill=/.test(tinted) ? tinted : tinted.replace('<svg', `<svg fill="${fg}"`);
  }, [logo, fg]);
  if (!xml) return keepSpace ? <View style={{ width: size, height: size }} /> : null;
  return <SvgXml xml={xml} width={size} height={size} accessibilityElementsHidden importantForAccessibility="no" />;
});

import * as shared from '@bibubots/shared';
import type { Extension } from '@bibubots/shared';
import { Image } from 'expo-image';
import { memo, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { Txt } from '@/components/ui';
import { useColors } from '@/lib/theme';

type Logo = { svg: string; mono: boolean };
/** Extension logos may be added to logos.ts later (EXTENSION_LOGOS); harness logos cover the rest. */
const EXTRA_LOGOS = (shared as unknown as { EXTENSION_LOGOS?: Record<string, Logo> }).EXTENSION_LOGOS ?? {};
const logoFor = (key: string): Logo | null => EXTRA_LOGOS[key] ?? shared.HARNESS_LOGOS[key] ?? null;

/** Extension icon: bundled logo key, https image or a letter tile. */
export const ExtIcon = memo(function ExtIcon({ icon, name, size = 36, status }: { icon: string | null; name: string; size?: number; status?: Extension['status'] }) {
  const c = useColors();
  const [broken, setBroken] = useState(false);
  const logo = icon && !icon.startsWith('https://') ? logoFor(icon) : null;
  const xml = useMemo(() => {
    if (!logo) return null;
    if (!logo.mono) return logo.svg;
    const tinted = logo.svg.replace(/currentColor/g, c.text);
    return /<svg[^>]*\sfill=/.test(tinted) ? tinted : tinted.replace('<svg', `<svg fill="${c.text}"`);
  }, [logo, c.text]);
  const radius = Math.round(size * 0.28);
  const dot = status === 'ok' ? c.success : status === 'needs_auth' ? c.warning : status === 'error' ? c.danger : status === 'disabled' ? c.muted : null;

  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.tile, { width: size, height: size, borderRadius: radius, borderColor: c.line, backgroundColor: xml || (icon && !broken) ? c.bg : c.surface2 }]}>
        {xml ? (
          <SvgXml xml={xml} width={size * 0.62} height={size * 0.62} />
        ) : icon?.startsWith('https://') && !broken ? (
          <Image source={{ uri: icon }} style={{ width: size * 0.7, height: size * 0.7 }} contentFit="contain" onError={() => setBroken(true)} />
        ) : (
          <Txt weight="600" muted style={{ fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.5) }}>
            {(name.trim()[0] ?? '?').toUpperCase()}
          </Txt>
        )}
      </View>
      {dot ? <View style={[styles.dot, { backgroundColor: dot, borderColor: c.surface }]} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  dot: { position: 'absolute', right: -2, bottom: -2, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
});

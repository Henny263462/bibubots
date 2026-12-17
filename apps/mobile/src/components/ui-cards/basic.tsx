import type { UiLeaf } from '@bibubots/shared';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { motion, useColors } from '@/lib/theme';

import { useAttachmentSource } from '../cards';
import { Icon } from '../icon';
import { Markdown } from '../markdown';
import { Press, Txt } from '../ui';
import { toneColor, ui, UiIconView } from './tokens';

export type LeafOf<T extends UiLeaf['type']> = Extract<UiLeaf, { type: T }>;

const TEXT_SIZE = { sm: { fontSize: 14, lineHeight: 20 }, md: { fontSize: 16, lineHeight: 23 }, lg: { fontSize: 19, lineHeight: 26 } } as const;

export function TextBlock({ b }: { b: LeafOf<'text'> }) {
  const c = useColors();
  const tone = b.tone ?? 'default';
  const accent = tone === 'success' || tone === 'warning' || tone === 'danger' || tone === 'info';
  const md = <Markdown text={b.text} color={tone === 'muted' ? c.muted : c.text} style={TEXT_SIZE[b.size ?? 'md']} />;
  if (!accent) return md;
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={[styles.accentBar, { backgroundColor: tone === 'info' ? c.line : toneColor(tone, c) }]} />
      <View style={{ flex: 1, minWidth: 0 }}>{md}</View>
    </View>
  );
}

export function HeadingBlock({ b }: { b: LeafOf<'heading'> }) {
  const c = useColors();
  return (
    <View style={ui.row}>
      {b.icon ? (
        <View style={[ui.tile, { backgroundColor: c.surface2 }]}>
          <UiIconView name={b.icon} size={17} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="700" style={{ fontSize: 17, lineHeight: 22 }}>
          {b.text}
        </Txt>
        {b.subtitle ? (
          <Txt variant="small" muted>
            {b.subtitle}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

export function DividerBlock() {
  const c = useColors();
  return <View style={[ui.hair, { backgroundColor: c.line, marginVertical: 2 }]} />;
}

export function BadgesBlock({ b }: { b: LeafOf<'badges'> }) {
  const c = useColors();
  return (
    <View style={styles.wrap}>
      {b.items.map((it, i) => {
        const tone = it.tone ?? 'default';
        const dot = tone !== 'default' && tone !== 'muted';
        return (
          <View key={i} style={[ui.pill, { backgroundColor: c.surface2 }]}>
            {dot ? <View style={[styles.dot, { backgroundColor: toneColor(tone, c) }]} /> : null}
            <Txt variant="tiny" weight="600" muted={tone === 'muted'}>
              {it.label}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

export function KvBlock({ b }: { b: LeafOf<'kv'> }) {
  const c = useColors();
  return (
    <View>
      {b.items.map((it, i) => (
        <View key={i} style={[styles.kv, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line }]}>
          {it.icon ? <UiIconView name={it.icon} size={15} color={c.muted} /> : null}
          <Txt variant="small" muted style={{ flexShrink: 0, maxWidth: '45%' }} numberOfLines={2}>
            {it.label}
          </Txt>
          <Txt variant="small" weight="500" selectable style={{ flex: 1, textAlign: 'right' }}>
            {it.value}
          </Txt>
        </View>
      ))}
    </View>
  );
}

export function StatBlock({ b }: { b: LeafOf<'stat'> }) {
  const c = useColors();
  const tc = b.trend === 'up' ? c.success : b.trend === 'down' ? c.danger : c.muted;
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="tiny" muted weight="600">
        {b.label}
      </Txt>
      <View style={[ui.row, { alignItems: 'flex-end', flexWrap: 'wrap' }]}>
        <Txt style={styles.statValue}>{b.value}</Txt>
        {b.delta || b.trend ? (
          <View style={[ui.row, { gap: 3, paddingBottom: 5 }]}>
            {b.trend && b.trend !== 'flat' ? <Icon name={b.trend === 'up' ? 'trending-up' : 'trending-down'} size={15} color={tc} strokeWidth={2.2} /> : b.trend === 'flat' ? <Txt color={tc}>→</Txt> : null}
            {b.delta ? (
              <Txt variant="small" weight="600" color={tc}>
                {b.delta}
              </Txt>
            ) : null}
          </View>
        ) : null}
      </View>
      {b.hint ? (
        <Txt variant="tiny" muted>
          {b.hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function ProgressBlock({ b }: { b: LeafOf<'progress'> }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const pct = Math.max(0, Math.min(100, b.value));
  const w = useSharedValue(reduced ? pct : 0);
  useEffect(() => {
    w.set(reduced ? pct : withTiming(pct, { duration: 420, easing: motion.ease }));
  }, [pct, reduced, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.get()}%` }));
  const tone = b.tone ?? 'default';
  return (
    <View style={{ gap: 6 }}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Txt variant="small" weight="500" style={{ flex: 1 }} numberOfLines={2}>
          {b.label ?? ''}
        </Txt>
        <Txt variant="small" weight="600" style={{ fontVariant: ['tabular-nums'] }}>
          {Math.round(pct)} %
        </Txt>
      </View>
      <View style={[styles.track, { backgroundColor: c.surface2 }]}>
        <Animated.View style={[styles.fill, { backgroundColor: tone === 'default' || tone === 'info' ? c.text : toneColor(tone, c) }, fill]} />
      </View>
      {b.hint ? (
        <Txt variant="tiny" muted>
          {b.hint}
        </Txt>
      ) : null}
    </View>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function LinkBlock({ b }: { b: LeafOf<'link'> }) {
  const c = useColors();
  return (
    <Press
      onPress={() => void WebBrowser.openBrowserAsync(b.url).catch(() => {})}
      accessibilityRole="link"
      accessibilityLabel={b.label}
      style={[styles.link, { borderColor: c.line, backgroundColor: c.surface }]}>
      <View style={[ui.tile, { backgroundColor: c.bg }]}>
        <Icon name="link" size={16} color={c.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="small" weight="600" numberOfLines={2}>
          {b.label}
        </Txt>
        {b.description ? (
          <Txt variant="tiny" muted numberOfLines={2}>
            {b.description}
          </Txt>
        ) : null}
        <Txt variant="tiny" muted numberOfLines={1}>
          {hostOf(b.url)}
        </Txt>
      </View>
      <Icon name="external" size={16} color={c.muted} />
    </Press>
  );
}

export function ImageBlock({ b }: { b: LeafOf<'image'> }) {
  const c = useColors();
  const isUrl = /^https?:\/\//i.test(b.src);
  const att = useAttachmentSource(isUrl ? '' : b.src);
  const source = isUrl ? { uri: b.src } : { uri: att.uri, headers: att.headers };
  const open = () => void WebBrowser.openBrowserAsync(isUrl ? b.src : att.openUrl).catch(() => {});
  return (
    <View style={{ gap: 6 }}>
      <Press onPress={open} accessibilityRole="imagebutton" accessibilityLabel={b.alt ?? b.caption ?? 'Bild'}>
        <Image source={source} style={[styles.image, { backgroundColor: c.surface2 }]} contentFit="cover" transition={motion.base} accessibilityLabel={b.alt} />
      </Press>
      {b.caption ? (
        <Txt variant="tiny" muted>
          {b.caption}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  accentBar: { width: 3, borderRadius: 2 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  kv: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  statValue: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth * 2, padding: 10 },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: 12 },
});

import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { memo, type ReactNode, useMemo } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { haptic } from '@/lib/haptics';
import { showToast } from '@/lib/store';
import { useColors, type Colors } from '@/lib/theme';

import { Icon } from './icon';
import { Press, Txt } from './ui';

/** Tiny markdown subset: paragraphs, headings, bold/italic/strike, inline code, code blocks, links, lists, quotes, rules. */

type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; level: number; text: string }
  | { t: 'code'; lang: string; text: string }
  | { t: 'list'; ordered: boolean; start: number; items: string[] }
  | { t: 'quote'; text: string }
  | { t: 'hr' };

const LIST_RE = /^\s{0,3}([-*+•]|\d{1,3}[.)])\s+(.*)$/;

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ t: 'p', text: para.join('\n') });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*```(\S*)\s*$/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i]!)) body.push(lines[i++]!);
      out.push({ t: 'code', lang: fence[1] ?? '', text: body.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      out.push({ t: 'h', level: h[1]!.length, text: h[2]! });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push({ t: 'hr' });
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      i--;
      out.push({ t: 'quote', text: q.join('\n') });
      continue;
    }
    const li = LIST_RE.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]!);
      const items: string[] = [];
      const start = ordered ? Number.parseInt(li[1]!, 10) : 1;
      while (i < lines.length) {
        const m = LIST_RE.exec(lines[i]!);
        if (m && /\d/.test(m[1]!) === ordered) items.push(m[2]!);
        else if (lines[i]!.trim() && /^\s{2,}/.test(lines[i]!) && items.length) items[items.length - 1] += `\n${lines[i]!.trim()}`;
        else break;
        i++;
      }
      i--;
      out.push({ t: 'list', ordered, start, items });
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\[[^\]\n]+\]\([^)\s]+\))|(~~[^~\n]+~~)|(\*[^*\s][^*\n]*?\*|\b_[^_\s][^_\n]*?_\b)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"*_])/;

function openLink(url: string) {
  if (/^https?:/i.test(url)) void WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
  else void Linking.openURL(url).catch(() => {});
}

function inline(text: string, c: Colors, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let k = 0;
  while (rest) {
    const m = INLINE_RE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const tok = m[0];
    const key = `${keyBase}-${k++}`;
    if (m[1]) {
      out.push(
        <Text key={key} style={[styles.inlineCode, { backgroundColor: c.surface2, color: c.text }]}>
          {tok.slice(1, -1)}
        </Text>,
      );
    } else if (m[2]) {
      out.push(
        <Text key={key} style={{ fontWeight: '700' }}>
          {inline(tok.slice(2, -2), c, key)}
        </Text>,
      );
    } else if (m[3]) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok)!;
      const url = lm[2]!;
      out.push(
        <Text key={key} style={styles.link} onPress={() => openLink(url)} accessibilityRole="link">
          {inline(lm[1]!, c, key)}
        </Text>,
      );
    } else if (m[4]) {
      out.push(
        <Text key={key} style={{ textDecorationLine: 'line-through' }}>
          {inline(tok.slice(2, -2), c, key)}
        </Text>,
      );
    } else if (m[5]) {
      out.push(
        <Text key={key} style={{ fontStyle: 'italic' }}>
          {inline(tok.slice(1, -1), c, key)}
        </Text>,
      );
    } else if (m[6]) {
      out.push(
        <Text key={key} style={styles.link} onPress={() => openLink(tok)} accessibilityRole="link">
          {tok}
        </Text>,
      );
    }
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

function CodeBlock({ lang, text, c }: { lang: string; text: string; c: Colors }) {
  return (
    <View style={[styles.codeBlock, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.codeHead}>
        <Txt variant="tiny" muted>
          {lang || 'Code'}
        </Txt>
        <Press
          hitSlop={8}
          accessibilityLabel="Code kopieren"
          onPress={() => {
            void Clipboard.setStringAsync(text);
            haptic.select();
            showToast('success', 'Kopiert');
          }}>
          <Icon name="copy" size={15} color={c.muted} />
        </Press>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12 }}>
        <Text style={[styles.code, { color: c.text }]}>{text}</Text>
      </ScrollView>
    </View>
  );
}

/** Text that contains a fenced code block (bubbles take their full width for it). */
export function hasCodeBlock(text: string): boolean {
  return /^\s*```/m.test(text);
}

/**
 * `colors` overrides theme tokens for the surface the text sits on (e.g. an inverted user bubble):
 * text, muted, line and surface/surface2 (inline code, code blocks).
 */
export const Markdown = memo(function Markdown({ text, color, style, colors }: { text: string; color?: string; style?: TextStyle; colors?: Partial<Colors> }) {
  const theme = useColors();
  const c: Colors = colors ? { ...theme, ...colors } : theme;
  const blocks = useMemo(() => parseBlocks(text), [text]);
  const base: TextStyle = { color: color ?? c.text, fontSize: 16, lineHeight: 23, ...style };
  return (
    <View style={{ gap: 8 }}>
      {blocks.map((b, i) => {
        const key = `b${i}`;
        switch (b.t) {
          case 'p':
            return (
              <Text key={key} style={base}>
                {inline(b.text, c, key)}
              </Text>
            );
          case 'h':
            return (
              <Text key={key} style={[base, { fontWeight: '700', fontSize: b.level <= 1 ? 20 : b.level === 2 ? 18 : 16, lineHeight: b.level <= 1 ? 26 : 24, marginTop: 4 }]}>
                {inline(b.text, c, key)}
              </Text>
            );
          case 'code':
            return <CodeBlock key={key} lang={b.lang} text={b.text} c={c} />;
          case 'quote':
            return (
              <View key={key} style={[styles.quote, { borderLeftColor: c.line }]}>
                <Text style={[base, { color: c.muted }]}>{inline(b.text, c, key)}</Text>
              </View>
            );
          case 'hr':
            return <View key={key} style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: c.line, marginVertical: 4 }} />;
          case 'list':
            return (
              <View key={key} style={{ gap: 4 }}>
                {b.items.map((item, j) => (
                  <View key={j} style={styles.li}>
                    <Text style={[base, styles.bullet, { color: b.ordered ? base.color : c.muted }]}>{b.ordered ? `${b.start + j}.` : '•'}</Text>
                    {/* flexShrink, not flex: 1 – a 0 flex-basis inside a content-sized bubble wraps one word per line. */}
                    <Text style={[base, styles.liText]}>{inline(item, c, `${key}-${j}`)}</Text>
                  </View>
                ))}
              </View>
            );
        }
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  inlineCode: { fontFamily: MONO, fontSize: 14 },
  link: { textDecorationLine: 'underline' },
  codeBlock: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  codeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  code: { fontFamily: MONO, fontSize: 13, lineHeight: 19 },
  quote: { borderLeftWidth: 3, paddingLeft: 10 },
  li: { flexDirection: 'row', gap: 8, paddingRight: 4 },
  liText: { flexShrink: 1, flexGrow: 0 },
  bullet: { minWidth: 16, textAlign: 'right' },
});

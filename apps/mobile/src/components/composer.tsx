import type { Bot, Message } from '@bibubots/shared';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputSelectionChangeEvent } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { api } from '@/lib/session';
import { previewOf, setDraft, showToast, useApp } from '@/lib/store';
import { motion, radius, space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Glass } from './glass';
import { HarnessLogo } from './harness-logo';
import { Icon } from './icon';
import { Press, Txt } from './ui';

interface LocalFile {
  uri: string;
  name: string;
  type: string;
}

interface PendingFile extends LocalFile {
  key: string;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  attachmentId?: string;
  abort?: () => void;
}

export interface SendPayload {
  text: string;
  attachmentIds: string[];
  mentions: string[];
  replyToId?: string;
}

/** Send ↔ stop morph: the arrow scales out while the square scales in. */
function SendButton({ mode, disabled, onPress }: { mode: 'send' | 'stop'; disabled: boolean; onPress: () => void }) {
  const c = useColors();
  const p = useSharedValue(mode === 'stop' ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(mode === 'stop' ? 1 : 0, { duration: motion.base, easing: motion.ease }));
  }, [mode, p]);
  const arrow = useAnimatedStyle(() => ({ opacity: 1 - p.get(), transform: [{ scale: 1 - 0.4 * p.get() }, { rotate: `${p.get() * 90}deg` }] }));
  const square = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ scale: 0.6 + 0.4 * p.get() }] }));
  const off = disabled && mode === 'send';
  return (
    <Press
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={mode === 'stop' ? 'Stoppen' : 'Senden'}
      style={[styles.send, { backgroundColor: off ? c.surface2 : c.accent }]}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, arrow]}>
        <Icon name="arrow-up" size={20} strokeWidth={2.2} color={off ? c.muted : c.onAccent} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, square]}>
        <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c.onAccent }} />
      </Animated.View>
    </Press>
  );
}

function ProgressRing({ value, color, track }: { value: number; color: string; track: string }) {
  return (
    <View style={{ width: 28, height: 4, borderRadius: 2, backgroundColor: track, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(value * 100)}%`, height: 4, backgroundColor: color }} />
    </View>
  );
}

export function Composer({
  conversationId,
  bots,
  isGroup,
  running,
  steer = false,
  replyTo,
  onCancelReply,
  onSend,
  onStop,
  modelLabel,
  modelHarness,
  onModelPress,
  placeholder,
}: {
  conversationId: string;
  bots: Bot[];
  isGroup: boolean;
  running: boolean;
  /** The running harness accepts steering: new messages join the current answer. */
  steer?: boolean;
  replyTo: Message | null;
  onCancelReply: () => void;
  onSend: (p: SendPayload) => Promise<boolean>;
  onStop: () => void;
  modelLabel?: string;
  /** Harness id of the model chip (provider logo). */
  modelHarness?: string;
  onModelPress?: () => void;
  placeholder: string;
}) {
  const c = useColors();
  const initial = useApp((s) => s.drafts[conversationId] ?? '');
  const allBots = useApp((s) => s.bots);
  const [text, setText] = useState(initial);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [tray, setTray] = useState(false);
  const [sel, setSel] = useState({ start: initial.length, end: initial.length });
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (replyTo) inputRef.current?.focus();
  }, [replyTo]);

  const uploading = files.some((f) => f.status === 'uploading');
  const ready = files.filter((f) => f.status === 'done' && f.attachmentId);
  const canSend = (text.trim().length > 0 || ready.length > 0) && !uploading;

  // @mention suggestions (groups): the word before the cursor starts with "@".
  const mention = useMemo(() => {
    if (!isGroup) return null;
    const before = text.slice(0, sel.start);
    const m = /(^|\s)@([\p{L}\p{N}_-]*)$/u.exec(before);
    if (!m) return null;
    const q = m[2]!.toLowerCase();
    const list = bots.filter((b) => b.name.toLowerCase().startsWith(q)).slice(0, 6);
    return list.length ? { query: m[2]!, start: before.length - m[2]!.length - 1, list } : null;
  }, [isGroup, text, sel.start, bots]);

  function change(t: string) {
    setText(t);
    setDraft(conversationId, t);
  }

  function pickMention(bot: Bot) {
    if (!mention) return;
    const name = bot.name.includes(' ') ? bot.name.replace(/\s+/g, '_') : bot.name;
    const next = `${text.slice(0, mention.start)}@${name} ${text.slice(sel.start)}`;
    change(next);
    const pos = mention.start + name.length + 2;
    setSel({ start: pos, end: pos });
    setTimeout(() => inputRef.current?.setSelection(pos, pos), 0);
    haptic.select();
  }

  function addFiles(list: LocalFile[]) {
    setTray(false);
    for (const f of list) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const ctrl = new AbortController();
      setFiles((cur) => [...cur, { ...f, key, progress: 0, status: 'uploading', abort: () => ctrl.abort() }]);
      api()
        .upload(f, f.name, { signal: ctrl.signal, onProgress: (progress) => setFiles((cur) => cur.map((x) => (x.key === key ? { ...x, progress } : x))) })
        .then((info) => setFiles((cur) => cur.map((x) => (x.key === key ? { ...x, status: 'done', progress: 1, attachmentId: info.id } : x))))
        .catch((e: unknown) => {
          setFiles((cur) => cur.map((x) => (x.key === key ? { ...x, status: 'error' } : x)));
          if (!ctrl.signal.aborted) showToast('error', e instanceof Error ? e.message : 'Upload fehlgeschlagen');
        });
    }
  }

  async function pickImage() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 0.85 });
    if (res.canceled) return;
    addFiles(res.assets.map((a, i) => ({ uri: a.uri, name: a.fileName ?? `bild-${i + 1}.jpg`, type: a.mimeType ?? 'image/jpeg' })));
  }

  async function pickDocument() {
    const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (res.canceled) return;
    addFiles(res.assets.map((a) => ({ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' })));
  }

  function removeFile(key: string) {
    setFiles((cur) => {
      cur.find((f) => f.key === key)?.abort?.();
      return cur.filter((f) => f.key !== key);
    });
  }

  async function send() {
    if (!canSend) return;
    const body = text.trim();
    const mentions = isGroup ? bots.filter((b) => new RegExp(`@${b.name.replace(/\s+/g, '_').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'iu').test(body)).map((b) => b.id) : [];
    const payload: SendPayload = { text: body, attachmentIds: ready.map((f) => f.attachmentId!), mentions, replyToId: replyTo?.id };
    haptic.light();
    const prevText = text;
    const prevFiles = files;
    change('');
    setFiles([]);
    const ok = await onSend(payload);
    if (!ok) {
      change(prevText);
      setFiles(prevFiles);
    }
  }

  const replyAuthor = replyTo ? (replyTo.author.kind === 'user' ? 'Du' : (allBots[replyTo.author.id ?? '']?.name ?? 'Bot')) : '';

  return (
    <Animated.View layout={LinearTransition.duration(motion.base).easing(motion.ease)} style={styles.wrap}>
      {mention ? (
        <Animated.View entering={FadeIn.duration(motion.fast).easing(motion.ease)} exiting={FadeOut.duration(motion.fast).easing(motion.ease)} style={[styles.popover, { backgroundColor: c.bg, borderColor: c.line }]}>
          {mention.list.map((b, i) => (
            <Press key={b.id} onPress={() => pickMention(b)} style={[styles.mentionRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
              <BotAvatar appearance={b.appearance} size={28} animated={false} />
              <Txt weight="600">{b.name}</Txt>
              <Txt variant="small" muted numberOfLines={1} style={{ flex: 1 }}>
                {b.role}
              </Txt>
            </Press>
          ))}
        </Animated.View>
      ) : null}

      {replyTo ? (
        <Animated.View entering={FadeIn.duration(motion.fast).easing(motion.ease)} style={[styles.reply, { backgroundColor: c.surface, borderLeftColor: c.text }]}>
          <View style={{ flex: 1 }}>
            <Txt variant="tiny" weight="600">
              Antwort an {replyAuthor}
            </Txt>
            <Txt variant="small" muted numberOfLines={1}>
              {previewOf(replyTo, allBots)?.replace(/^Du: /, '') ?? '…'}
            </Txt>
          </View>
          <Press onPress={onCancelReply} hitSlop={8} accessibilityLabel="Antwort abbrechen">
            <Icon name="x" size={18} color={c.muted} />
          </Press>
        </Animated.View>
      ) : null}

      {files.length ? (
        <Animated.ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 2 }} style={{ marginBottom: 8, flexGrow: 0 }}>
          {files.map((f) => (
            <Animated.View key={f.key} entering={FadeIn.duration(motion.fast).easing(motion.ease)} style={[styles.fileChip, { backgroundColor: c.surface, borderColor: f.status === 'error' ? c.danger : c.line }]}>
              <Icon name={f.type.startsWith('image/') ? 'image' : 'file'} size={16} color={c.text} />
              <View style={{ maxWidth: 140, gap: 3 }}>
                <Txt variant="small" numberOfLines={1}>
                  {f.name}
                </Txt>
                {f.status === 'uploading' ? <ProgressRing value={f.progress} color={c.text} track={c.surface2} /> : f.status === 'error' ? <Txt variant="tiny" color={c.danger}>Fehlgeschlagen</Txt> : null}
              </View>
              <Press onPress={() => removeFile(f.key)} hitSlop={8} accessibilityLabel={`${f.name} entfernen`}>
                <Icon name="x" size={16} color={c.muted} />
              </Press>
            </Animated.View>
          ))}
        </Animated.ScrollView>
      ) : null}

      {tray ? (
        <Animated.View entering={FadeIn.duration(motion.fast).easing(motion.ease)} style={styles.tray}>
          <Press onPress={() => void pickImage()} style={[styles.trayBtn, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Icon name="image" size={18} color={c.text} />
            <Txt variant="small" weight="600">
              Foto
            </Txt>
          </Press>
          <Press onPress={() => void pickDocument()} style={[styles.trayBtn, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Icon name="file" size={18} color={c.text} />
            <Txt variant="small" weight="600">
              Datei
            </Txt>
          </Press>
        </Animated.View>
      ) : null}

      {running && canSend ? (
        <Animated.View entering={FadeIn.duration(motion.fast).easing(motion.ease)} exiting={FadeOut.duration(motion.fast).easing(motion.ease)} style={styles.hint}>
          <Txt variant="tiny" muted>
            {steer ? 'Wird an die laufende Antwort angehängt' : 'Wird nach der laufenden Antwort beantwortet'}
          </Txt>
        </Animated.View>
      ) : null}

      <Glass style={styles.pill} interactive>
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={change}
          onSelectionChange={(e: TextInputSelectionChangeEvent) => setSel(e.nativeEvent.selection)}
          placeholder={placeholder}
          placeholderTextColor={c.muted}
          selectionColor={c.text}
          multiline
          style={[styles.input, { color: c.text }]}
          accessibilityLabel="Nachricht"
          submitBehavior="newline"
        />
        <View style={styles.toolbar}>
          <Press
            onPress={() => {
              haptic.select();
              setTray((t) => !t);
            }}
            style={[styles.round, { borderColor: c.line }]}
            accessibilityLabel="Anhang hinzufügen">
            <Icon name={tray ? 'x' : 'plus'} size={18} color={c.text} />
          </Press>
          {modelLabel ? (
            <Press onPress={onModelPress} style={[styles.modelChip, { borderColor: c.line }]} accessibilityLabel={`Modell: ${modelLabel}`}>
              <HarnessLogo harnessId={modelHarness} size={14} />
              <Txt variant="small" weight="500" numberOfLines={1} style={{ maxWidth: 180 }}>
                {modelLabel}
              </Txt>
              <Icon name="chevron-down" size={14} color={c.muted} />
            </Press>
          ) : null}
          <View style={{ flex: 1 }} />
          {running && canSend ? (
            <Animated.View entering={FadeIn.duration(motion.fast).easing(motion.ease)} exiting={FadeOut.duration(motion.fast).easing(motion.ease)}>
              <SendButton mode="send" disabled={false} onPress={() => void send()} />
            </Animated.View>
          ) : null}
          <SendButton mode={running ? 'stop' : 'send'} disabled={!canSend} onPress={running ? onStop : () => void send()} />
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.md, paddingTop: space.sm },
  pill: { borderRadius: radius.composer, paddingTop: 10, paddingHorizontal: 8, paddingBottom: 8, overflow: 'hidden' },
  input: { fontSize: 16, lineHeight: 22, minHeight: 26, maxHeight: 22 * 6 + 8, paddingHorizontal: 8, paddingTop: 2, paddingBottom: 6, textAlignVertical: 'top' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 36, height: 36, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  modelChip: { height: 36, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  send: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 8, borderLeftWidth: 3, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 10, paddingVertical: 8 },
  hint: { paddingHorizontal: 14, marginBottom: 6 },
  tray: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  trayBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 16, height: 40 },
  popover: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, marginBottom: 8, overflow: 'hidden' },
  mentionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 48 },
});

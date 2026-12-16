import type { Message } from '@bibubots/shared';
import * as Clipboard from 'expo-clipboard';
import { Alert, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorText } from '@/lib/session';
import { removeMessage, showToast } from '@/lib/store';
import { motion, radius, space, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import { Pop, toggleReaction } from './parts';
import { Press, Txt } from './ui';
import { openWorklog, stepCount } from './worklog';

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅', '👀'];

export function messageText(m: Message): string {
  return m.parts
    .filter((p) => p.type === 'text')
    .map((p) => (p as { text: string }).text)
    .join('\n\n')
    .trim();
}

export function MessageActions({ message, onClose, onReply }: { message: Message | null; onClose: () => void; onReply: (m: Message) => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  if (!message) return null;
  const text = messageText(message);

  const actions: { icon: IconName; label: string; danger?: boolean; run: () => void }[] = [
    {
      icon: 'reply',
      label: 'Antworten',
      run: () => {
        onReply(message);
        onClose();
      },
    },
  ];
  if (text) {
    actions.unshift({
      icon: 'copy',
      label: 'Kopieren',
      run: () => {
        void Clipboard.setStringAsync(text);
        showToast('success', 'Kopiert');
        onClose();
      },
    });
  }
  if (message.author.kind === 'bot' && stepCount(message) > 0) {
    actions.push({
      icon: 'list',
      label: 'Arbeitsverlauf anzeigen',
      run: () => {
        onClose();
        // Let the RN modal finish closing before presenting the sheet (iOS can only show one).
        setTimeout(() => openWorklog(message), 250);
      },
    });
  }
  actions.push({
    icon: 'trash',
    label: 'Löschen',
    danger: true,
    run: () => {
      onClose();
      Alert.alert('Nachricht löschen?', 'Sie wird für alle in diesem Chat entfernt.', [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Löschen',
          style: 'destructive',
          onPress: async () => {
            try {
              await api().call('DELETE /api/messages/:id', { params: { id: message.id } });
              removeMessage(message.conversationId, message.id);
            } catch (e) {
              showToast('error', errorText(e));
            }
          },
        },
      ]);
    },
  });

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Animated.View entering={FadeIn.duration(motion.fast)} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Schließen" />
      </Animated.View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]} pointerEvents="box-none">
        <Animated.View entering={FadeInDown.duration(motion.slow).easing(Easing.out(Easing.quad)).withInitialValues({ transform: [{ translateY: 8 }] })} style={{ gap: space.sm }}>
          {text ? (
            <View style={[styles.preview, { backgroundColor: c.bg, borderColor: c.line }]}>
              <Txt numberOfLines={4}>{text}</Txt>
            </View>
          ) : null}
          <View style={[styles.reactionBar, { backgroundColor: c.bg, borderColor: c.line }]}>
            {QUICK_REACTIONS.map((e) => (
              <Pop key={e}>
                <Press
                  onPress={() => {
                    void toggleReaction(message, e);
                    onClose();
                  }}
                  style={styles.emoji}
                  accessibilityLabel={`Mit ${e} reagieren`}>
                  <Txt style={{ fontSize: 26, lineHeight: 32 }}>{e}</Txt>
                </Press>
              </Pop>
            ))}
          </View>
          <View style={[styles.actions, { backgroundColor: c.bg, borderColor: c.line }]}>
            {actions.map((a, i) => (
              <Press key={a.label} onPress={a.run} style={[styles.action, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line }]}>
                <Txt color={a.danger ? c.danger : c.text} style={{ flex: 1 }}>
                  {a.label}
                </Txt>
                <Icon name={a.icon} size={20} color={a.danger ? c.danger : c.text} />
              </Press>
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}


const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: space.lg },
  preview: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.lg },
  reactionBar: { flexDirection: 'row', justifyContent: 'space-between', borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 10, paddingVertical: 6 },
  emoji: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  actions: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  action: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, height: 52 },
});

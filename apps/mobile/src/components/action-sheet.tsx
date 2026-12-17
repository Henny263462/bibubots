import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { motion, radius, space, useColors } from '@/lib/theme';

import { Press, Txt } from './ui';

export interface SheetAction {
  label: string;
  /** Muted second line. */
  detail?: string;
  /** Leading element (emoji, avatar …). */
  left?: ReactNode;
  /** Trailing muted hint, e.g. "Tippen zum Entfernen". */
  hint?: string;
  destructive?: boolean;
  /** Omit for a plain, non-tappable row. */
  run?: () => void;
}

interface SheetState {
  sheet: { title?: string; actions: SheetAction[] } | null;
}

const useSheet = create<SheetState>(() => ({ sheet: null }));

/** Imperative bottom sheet (Android has no native multi-option sheet; Alert shows at most three buttons). */
export function showActionSheet(title: string | undefined, actions: SheetAction[]) {
  useSheet.setState({ sheet: { title, actions } });
}

export function closeActionSheet() {
  useSheet.setState({ sheet: null });
}

/** Mounted once in the root layout. */
export function ActionSheetHost() {
  const sheet = useSheet((s) => s.sheet);
  const c = useColors();
  const insets = useSafeAreaInsets();
  if (!sheet) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={closeActionSheet} statusBarTranslucent navigationBarTranslucent>
      <Animated.View entering={FadeIn.duration(motion.fast).easing(motion.ease)} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeActionSheet} accessibilityLabel="Schließen" />
      </Animated.View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]} pointerEvents="box-none">
        <Animated.View entering={FadeInDown.duration(motion.slow).easing(motion.ease).withInitialValues({ transform: [{ translateY: 10 }] })} style={{ gap: space.sm }}>
          <View style={[styles.card, { backgroundColor: c.bg, borderColor: c.line }]}>
            {sheet.title ? (
              <View style={[styles.title, { borderBottomColor: c.line }]}>
                <Txt variant="small" muted weight="600" numberOfLines={1} style={{ textAlign: 'center' }}>
                  {sheet.title}
                </Txt>
              </View>
            ) : null}
            {sheet.actions.map((a, i) => {
              const body = (
                <>
                  {a.left}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt color={a.destructive ? c.danger : c.text} numberOfLines={1}>
                      {a.label}
                    </Txt>
                    {a.detail ? (
                      <Txt variant="tiny" muted numberOfLines={1}>
                        {a.detail}
                      </Txt>
                    ) : null}
                  </View>
                  {a.hint ? (
                    <Txt variant="tiny" muted>
                      {a.hint}
                    </Txt>
                  ) : null}
                </>
              );
              const style = [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line }];
              return a.run ? (
                <Press
                  key={`${a.label}${i}`}
                  onPress={() => {
                    closeActionSheet();
                    a.run?.();
                  }}
                  style={style}
                  accessibilityRole="button">
                  {body}
                </Press>
              ) : (
                <View key={`${a.label}${i}`} style={style}>
                  {body}
                </View>
              );
            })}
          </View>
          <Press onPress={closeActionSheet} style={[styles.card, styles.cancel, { backgroundColor: c.bg, borderColor: c.line }]} accessibilityRole="button">
            <Txt weight="600">Abbrechen</Txt>
          </Press>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: space.lg },
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  title: { paddingHorizontal: space.lg, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 52, paddingVertical: 8 },
  cancel: { height: 52, alignItems: 'center', justifyContent: 'center' },
});

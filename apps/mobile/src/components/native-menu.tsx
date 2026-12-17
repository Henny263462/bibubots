import { showActionSheet } from './action-sheet';
import type { NativeMenuProps } from './native-menu-types';
import { Press } from './ui-base';

/** Fallback (web): the trigger opens the in-app action sheet. iOS/Android use native menus (see .ios/.android files). */
export function NativeMenu({ sections, title, style, accessibilityLabel, children }: NativeMenuProps) {
  return (
    <Press
      style={style}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() =>
        showActionSheet(
          title ?? '',
          sections.flat().map((it) => ({ label: it.title, destructive: it.destructive, run: it.run })),
        )
      }>
      {children}
    </Press>
  );
}

import { MenuView, type MenuAction } from '@expo/ui/community/menu';
import { View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { useScheme } from '@/lib/theme';

import { findItem, type NativeMenuProps } from './native-menu-types';

/** Material 3 dropdown (Jetpack Compose) anchored to the trigger; sections become menu groups. */
export function NativeMenu({ sections, style, accessibilityLabel, children }: NativeMenuProps) {
  const scheme = useScheme();
  const actions: MenuAction[] = sections.map((items, i) => ({
    id: `section-${i}`,
    title: '',
    displayInline: true,
    subactions: items.map((it) => ({ id: it.id, title: it.title, attributes: it.destructive ? { destructive: true } : undefined })),
  }));
  return (
    <MenuView
      style={style}
      colorScheme={scheme}
      actions={actions}
      onOpenMenu={() => haptic.light()}
      onPressAction={(e) => findItem(sections, e.nativeEvent.event)?.run()}>
      <View accessible accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
        {children}
      </View>
    </MenuView>
  );
}

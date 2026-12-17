import { Button, Host, Menu, RNHostView, Section } from '@expo/ui/swift-ui';
import { View } from 'react-native';

import { useScheme } from '@/lib/theme';

import type { NativeMenuProps } from './native-menu-types';

/**
 * Tap-to-open SwiftUI `Menu` (UIMenu): anchored dropdown, Liquid Glass on iOS 26,
 * SF Symbols, destructive items in red, dividers between sections.
 */
export function NativeMenu({ sections, title, style, accessibilityLabel, children }: NativeMenuProps) {
  const scheme = useScheme();
  return (
    <Host style={style} ignoreSafeArea="all" colorScheme={scheme === 'dark' ? 'dark' : 'light'}>
      <Menu
        label={
          <RNHostView matchContents boundedByHost>
            <View accessible accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
              {children}
            </View>
          </RNHostView>
        }>
        {sections.map((items, i) => (
          <Section key={i} title={i === 0 ? title : undefined}>
            {items.map((it) => (
              <Button key={it.id} label={it.title} systemImage={it.sf} role={it.destructive ? 'destructive' : undefined} onPress={it.run} />
            ))}
          </Section>
        ))}
      </Menu>
    </Host>
  );
}

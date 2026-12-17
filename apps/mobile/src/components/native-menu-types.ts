import type { ButtonProps } from '@expo/ui/swift-ui';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

/** SF Symbol name (iOS menus); Android menus show titles only. */
export type MenuSymbol = NonNullable<ButtonProps['systemImage']>;

export interface MenuItem {
  id: string;
  title: string;
  sf?: MenuSymbol;
  destructive?: boolean;
  run: () => void;
}

/** Items grouped into sections (iOS: divider between sections, Android: Material menu groups). */
export type MenuSections = MenuItem[][];

export interface NativeMenuProps {
  sections: MenuSections;
  /** Small header line above the items (iOS only). */
  title?: string;
  /** Size of the trigger; the menu anchors to it. */
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
  /** The visible trigger. Must not be pressable itself – the menu owns the tap. */
  children: ReactNode;
}

export function findItem(sections: MenuSections, id: string): MenuItem | undefined {
  for (const s of sections) for (const it of s) if (it.id === id) return it;
  return undefined;
}

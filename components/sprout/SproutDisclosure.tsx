import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { CHEVRON, INK } from './sproutTheme';

export interface SproutDisclosureProps {
  title: string;
  children: React.ReactNode;
  /** Start expanded. Default collapsed. */
  defaultOpen?: boolean;
}

/**
 * A row that opens and closes its content. The header is a 48 pt button with
 * expanded state for screen readers. Put it inside a card if it needs one.
 */
export function SproutDisclosure({ title, children, defaultOpen = false }: SproutDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        style={[{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }]}
      >
        <Text style={[{ fontSize: 15, fontWeight: '600', color: INK }]}>{title}</Text>
        <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={24} color={CHEVRON} />
      </Pressable>
      {open ? <View style={[{ paddingHorizontal: 16, paddingBottom: 16 }]}>{children}</View> : null}
    </View>
  );
}

export default SproutDisclosure;

import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

type Option = { value: string; label: string; icon: ComponentProps<typeof MaterialCommunityIcons>['name'] };
type Props = {
  label: string;
  options: readonly Option[];
  value: string[];
  onChange: (value: string[]) => void;
  error?: string;
  /** For a list of things already chosen: a tap takes one out. */
  removable?: boolean;
  /** Two equal columns, for an even number of short labels. */
  grid?: boolean;
};

/** UI-2: replaces a checkbox list. The icon turns into a tick, so the state never depends on colour alone. */
export function Chips({ label, options, value, onChange, error, removable = false, grid = false }: Props) {
  return (
    <View style={styles.wrap}>
      <Txt weight="bold">{label}</Txt>
      <View style={styles.row}>
        {options.map((o) => {
          const on = value.includes(o.value);
          const color = on ? colors.white : colors.ink;
          return (
            <Press
              key={o.value}
              onPress={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              accessibilityRole={removable ? 'button' : 'checkbox'}
              accessibilityLabel={removable ? `Remove ${o.label}` : o.label}
              accessibilityState={removable ? undefined : { checked: on }}
              style={[styles.chip, grid && styles.cell, on && styles.on]}
            >
              <MaterialCommunityIcons name={on && !removable ? 'check-bold' : o.icon} size={20} color={color} />
              <Txt weight="bold" color={color} style={styles.text}>{o.label}</Txt>
            </Press>
          );
        })}
      </View>
      {!!error && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{error}</Txt>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 14, maxWidth: '100%',
    backgroundColor: colors.white, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.outline,
  },
  cell: { flexBasis: '40%', flexGrow: 1, minHeight: 48, paddingHorizontal: 10, justifyContent: 'center' },
  on: { backgroundColor: colors.deep, borderColor: colors.deep },
  text: { flexShrink: 1 },
});

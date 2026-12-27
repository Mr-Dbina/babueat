import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Field } from '@/components/field';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { Txt } from '@/components/txt';
import { colors } from '@/theme';
import { findOptions, type Option } from '@/utils/options';

type Props = {
  label: string;
  options: readonly Option[];
  /** A list lets the user tick several, and the sheet stays open. */
  value: string | null | string[];
  placeholder?: string;
  error?: string;
  /** With a list, this is the one that was tapped. */
  onChange: (value: string) => void;
};

/** UI-1: replaces the system dropdown. */
export function Select({ label, options, value, placeholder = 'Choose one', error, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const several = Array.isArray(value);
  const isOn = (o: Option) => (several ? value.includes(o.value) : o.value === value);
  const chosen = several ? undefined : options.find(isOn)?.label;
  const found = findOptions(options, query);
  const close = () => setOpen(false);

  return (
    <View style={styles.wrap}>
      <Txt weight="bold">{label}</Txt>
      <Press
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        accessibilityLabel={`${label}: ${chosen ?? placeholder}${error ? `. ${error}` : ''}`}
        accessibilityHint="Opens a list"
        accessibilityState={{ expanded: open }}
        style={[styles.trigger, !!error && styles.wrong]}
      >
        <Txt color={chosen ? colors.ink : colors.mute} style={styles.grow}>{chosen ?? placeholder}</Txt>
        <MaterialCommunityIcons name="chevron-down" size={24} color={colors.ink} />
      </Press>
      {!!error && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{error}</Txt>}
      <Sheet visible={open} onClose={close} title={label}>
        {options.length > 8 && <Field label="Search" value={query} onChangeText={setQuery} />}
        <FlatList
          data={found}
          keyExtractor={(o) => o.value}
          keyboardShouldPersistTaps="handled"
          style={styles.list}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={Divider}
          ListEmptyComponent={<Txt color={colors.mute} style={styles.empty}>Nothing matches “{query.trim()}”.</Txt>}
          renderItem={({ item }) => (
            <Press
              onPress={() => {
                onChange(item.value);
                if (!several || item.action) close();
              }}
              accessibilityRole={item.action ? 'button' : several ? 'checkbox' : 'radio'}
              accessibilityLabel={item.label}
              accessibilityState={item.action ? undefined : { checked: isOn(item) }}
              style={styles.row}
            >
              <Txt weight={isOn(item) ? 'black' : 'medium'} size={17} style={styles.grow}>{item.label}</Txt>
              {isOn(item) && <MaterialCommunityIcons name="check-circle" size={24} color={colors.leaf} />}
            </Press>
          )}
        />
      </Sheet>
    </View>
  );
}

const Divider = () => <View style={styles.divider} />;

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  trigger: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 10, paddingHorizontal: 18,
    backgroundColor: colors.white, borderRadius: 27, borderWidth: 2, borderColor: colors.outline,
  },
  wrong: { borderColor: colors.danger },
  grow: { flex: 1 },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 8 },
  divider: { height: 1, backgroundColor: colors.line },
  empty: { paddingVertical: 24, textAlign: 'center' },
});

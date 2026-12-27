import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Slider } from '@/components/slider';
import { Txt } from '@/components/txt';
import { colors, fonts, radius } from '@/theme';
import { formatPeso, parsePeso, stripLeadingZeros } from '@/utils/money';

type Props = {
  label: string;
  value: number;
  /** Range of the slider. Typing may go above it. */
  min: number;
  max: number;
  step: number;
  /** Gives 0 while the typed amount is not valid, so an older amount is never saved in its place. */
  onChange: (centavos: number) => void;
};

/** UI-4: large peso amount, set by sliding or by tapping it and typing. All values are centavos. */
export function BudgetInput({ label, value, min, max, step, onChange }: Props) {
  // Holds the raw text only while typing, so commas do not jump around under the cursor.
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && parsePeso(draft) === null;
  return (
    <View style={styles.card}>
      <Txt weight="bold">{label}</Txt>
      <TextInput
        value={draft ?? formatPeso(value)}
        onFocus={() => setDraft(formatPeso(value).replace(/[₱,]/g, '').replace(/\.00$/, ''))}
        onChangeText={(text) => {
          setDraft(stripLeadingZeros(text));
          onChange(parsePeso(text) ?? 0);
        }}
        onBlur={() => setDraft(null)}
        keyboardType="decimal-pad"
        returnKeyType="done"
        selectTextOnFocus
        accessibilityLabel={`${label}, ${formatPeso(value)}`}
        accessibilityHint="Type an amount in pesos"
        // Already 36 px. Growing it past 1.4 times would push a five-figure budget off a small screen.
        maxFontSizeMultiplier={1.4}
        style={[styles.amount, draft !== null && styles.editing]}
      />
      <Txt size={14} color={invalid ? colors.danger : colors.mute} weight={invalid ? 'bold' : 'medium'} accessibilityLiveRegion="polite" style={styles.hint}>
        {invalid ? 'Type an amount above zero, such as 1,234.50.' : 'Slide, or tap the amount to type.'}
      </Txt>
      <Slider label={label} value={value} min={min} max={max} step={step} format={formatPeso} onChange={(centavos) => {
        // Sliding while the amount is being typed must replace the typed text.
        setDraft(null);
        onChange(centavos);
      }} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  amount: {
    fontFamily: fonts.black, fontSize: 36, color: colors.ink, textAlign: 'center', paddingVertical: 4, paddingHorizontal: 0,
    borderBottomWidth: 2, borderColor: colors.outline,
  },
  editing: { borderColor: colors.deep },
  hint: { textAlign: 'center' },
});

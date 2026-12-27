import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors, fonts } from '@/theme';

type Props = Omit<TextInputProps, 'style' | 'placeholder' | 'secureTextEntry'> & {
  label: string;
  error?: string | null;
  password?: boolean;
};

/** `label` is also the hint inside the box. Give `accessibilityLabel` too when it does not name the field by itself. */
export function Field({ label, accessibilityLabel = label, error, password = false, onFocus, onBlur, ...props }: Props) {
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <View style={[styles.box, focused && styles.focused, !!error && styles.wrong]}>
        <TextInput
          autoCapitalize="none"
          {...props}
          placeholder={label}
          placeholderTextColor={colors.mute}
          accessibilityLabel={error ? `${accessibilityLabel}. ${error}` : accessibilityLabel}
          secureTextEntry={password && !shown}
          autoCorrect={false}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={styles.input}
        />
        {password && (
          <Press onPress={() => setShown(!shown)} accessibilityLabel={shown ? 'Hide password' : 'Show password'} style={styles.eye}>
            <Txt weight="bold">{shown ? 'Hide' : 'Show'}</Txt>
          </Press>
        )}
      </View>
      {!!error && (
        <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  box: {
    flexDirection: 'row', alignItems: 'center', minHeight: 54, borderRadius: 27,
    backgroundColor: colors.white, borderWidth: 2, borderColor: colors.outline,
  },
  focused: { borderColor: colors.deep },
  wrong: { borderColor: colors.danger },
  input: { flex: 1, minHeight: 50, paddingHorizontal: 20, paddingVertical: 10, fontFamily: fonts.medium, fontSize: 16, color: colors.ink },
  eye: { paddingHorizontal: 16 },
  error: { paddingHorizontal: 20, textAlign: 'left' },
});

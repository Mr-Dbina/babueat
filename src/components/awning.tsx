import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/theme';

const STRIPE = 48;

/** The shop awning from the login page. Solid behind the status bar so its icons stay readable. */
export function Awning() {
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  return (
    <View importantForAccessibility="no-hide-descendants">
      <View style={{ height: top, backgroundColor: colors.deep }} />
      <View style={styles.row}>
        {Array.from({ length: Math.ceil(width / STRIPE) }, (_, i) => (
          <View key={i} style={[styles.stripe, { backgroundColor: i % 2 ? colors.white : colors.leaf }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', height: 34, overflow: 'hidden' },
  stripe: { width: STRIPE, height: 34, borderBottomLeftRadius: STRIPE / 2, borderBottomRightRadius: STRIPE / 2 },
});

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useAccount } from '@/hooks/use-account';
import { useSubmit } from '@/hooks/use-submit';
import { colors, radius } from '@/theme';
import { pricesFrom } from '@/utils/region';

/** Which region the prices are for, and a button that asks the phone again. */
export function RegionCard() {
  const { active, locate } = useAccount();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  if (!active) return null;
  return (
    <View style={styles.card}>
      <Txt weight="bold">Prices near you</Txt>
      <Txt color={colors.mute} accessibilityLiveRegion="polite">{pricesFrom(active.region)}</Txt>
      {!!error && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{error}</Txt>}
      <Button
        variant="light"
        label={active.region === 'PH' ? 'Use my location' : 'Update location'}
        icon={<MaterialCommunityIcons name="map-marker-outline" size={20} color={colors.ink} />}
        busyLabel="Finding your region…"
        busy={!!busy}
        onPress={() => submit('locate', async () => {
          await locate(true);
          toast('Location updated. Your next plan uses these prices.');
        })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
});

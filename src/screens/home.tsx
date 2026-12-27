import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { RegionCard } from '@/components/region-card';
import { Txt } from '@/components/txt';
import { useAccount } from '@/hooks/use-account';
import { useSubmit } from '@/hooks/use-submit';
import { colors, radius } from '@/theme';
import { logOut } from '@/utils/auth';

/** SCR-8: the way to every other screen, and the account. */
export function HomeScreen() {
  const { user } = useAccount();
  const { bottom } = useSafeAreaInsets();
  const router = useRouter();
  const { busy, submit } = useSubmit();

  return (
    <View style={styles.page}>
      <Awning />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <Txt weight="black" size={28} accessibilityRole="header">BabuEat</Txt>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Plan your meals</Txt>
          <Txt color={colors.mute}>Set a budget, the days and meals, and the food you already have.</Txt>
          <Button label="New plan" onPress={() => router.navigate('/new-plan')} />
          <Button variant="light" label="Open current plan" onPress={() => router.navigate('/plan')} />
          <Button variant="light" label="Edit setup" onPress={() => router.navigate('/setup')} />
        </View>
        <RegionCard />
        <View>
          <Txt color={colors.mute} style={styles.center}>Logged in as {user?.email}</Txt>
          <Button variant="link" label="Log out" disabled={!!busy} onPress={() => submit('out', logOut)} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  center: { textAlign: 'center' },
});

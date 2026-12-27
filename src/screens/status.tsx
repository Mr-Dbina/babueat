import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AuthScreen } from '@/components/auth-screen';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Txt } from '@/components/txt';
import { useAccount } from '@/hooks/use-account';
import { colors, radius } from '@/theme';
import { logOut } from '@/utils/auth';

export function LoadingScreen() {
  return (
    <View style={styles.page}>
      <Awning />
      <SkeletonGroup label="Loading" style={styles.content}>
        <Skeleton width="60%" height={32} />
        <View style={styles.card}>
          <Skeleton width="40%" height={20} />
          <Skeleton height={54} borderRadius={27} />
          <Skeleton height={54} borderRadius={27} />
        </View>
      </SkeletonGroup>
    </View>
  );
}

export function RetryScreen() {
  const { problem, retry, user } = useAccount();
  return (
    <ProblemScreen problem={problem} retry={retry}>
      {!!user && <Button variant="link" label="Log out" onPress={logOut} />}
    </ProblemScreen>
  );
}

/** Something did not load. `children` is the way out besides trying again. */
export function ProblemScreen({ problem, retry, children }: { problem: string | null; retry: () => void; children: ReactNode }) {
  return (
    <AuthScreen compact title="BabuEat could not load" subtitle="Your account is safe." error={problem}>
      <Button label="Try again" onPress={retry} />
      {children}
    </AuthScreen>
  );
}

/** Above data that is still shown after a refresh failed. */
export function NotUpdated() {
  return (
    <View style={styles.note} accessible accessibilityLiveRegion="polite">
      <MaterialCommunityIcons name="cloud-off-outline" size={24} color={colors.danger} />
      <Txt weight="bold" style={styles.grow}>Not updated. Check your connection, then open this screen again.</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  note: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  grow: { flex: 1 },
});

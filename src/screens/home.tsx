import { MaterialCommunityIcons } from '@expo/vector-icons';
import { setStringAsync } from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Select } from '@/components/select';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useAccount } from '@/hooks/use-account';
import { useSubmit } from '@/hooks/use-submit';
import { colors, radius } from '@/theme';
import { logOut } from '@/utils/auth';
import { formatInviteCode, inviteMessage, REGIONS } from '@/utils/household';

/** The household in use, its invite code, and the way to another one (US-2). */
export function HomeScreen() {
  const { user, households, active, openHousehold } = useAccount();
  const { bottom } = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { busy, submit } = useSubmit();
  if (!active) return null;
  const code = formatInviteCode(active.invite_code);

  return (
    <View style={styles.page}>
      <Awning />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="black" size={28} accessibilityRole="header">{active.name}</Txt>
          <Txt color={colors.mute}>{REGIONS.find((r) => r.value === active.region)?.label} prices</Txt>
        </View>
        {households.length > 1 && (
          <Select
            label="Household"
            options={households.map((h) => ({ value: h.id, label: h.name }))}
            value={active.id}
            onChange={openHousehold}
          />
        )}
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Plan your meals</Txt>
          <Txt color={colors.mute}>Set a budget, the days and meals, and the food you already have.</Txt>
          <Button label="New plan" onPress={() => router.navigate('/new-plan')} />
          <Button variant="light" label="Open current plan" onPress={() => router.navigate('/plan')} />
          <Button variant="light" label="Edit setup" onPress={() => router.navigate('/setup')} />
        </View>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Invite someone</Txt>
          <Txt color={colors.mute}>Anyone with this code can join and see this household.</Txt>
          <Txt weight="black" size={20} selectable style={styles.code}>{code}</Txt>
          <Button
            label="Share code"
            icon={<MaterialCommunityIcons name="share-variant" size={20} color={colors.white} />}
            onPress={() => {
              Share.share({ message: inviteMessage(active.name, active.invite_code) }).catch(() => toast('Sharing did not open. Copy the code instead.'));
            }}
          />
          <Button
            variant="light"
            label="Copy code"
            icon={<MaterialCommunityIcons name="content-copy" size={20} color={colors.ink} />}
            onPress={() => {
              setStringAsync(code).then(() => toast('Invite code copied.'), () => toast('The code was not copied. Try again.'));
            }}
          />
        </View>
        <Button variant="light" label="Add another household" onPress={() => router.navigate('/add-household')} />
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
  heading: { gap: 4 },
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  code: { textAlign: 'center' },
  center: { textAlign: 'center' },
});

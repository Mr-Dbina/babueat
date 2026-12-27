import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Select } from '@/components/select';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useAccount } from '@/hooks/use-account';
import { useSubmit } from '@/hooks/use-submit';
import { colors, radius } from '@/theme';
import { logOut } from '@/utils/auth';
import { householdNameProblem, parseInviteCode, REGIONS } from '@/utils/household';
import { problemText } from '@/utils/messages';
import { supabase } from '@/utils/supabase';

/** SCR-2: create or join a household. `adding` is for someone who already has one. */
export function HouseholdScreen({ adding = false }: { adding?: boolean }) {
  const { user, openHousehold } = useAccount();
  const { bottom } = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [name, setName] = useState('');
  const [region, setRegion] = useState<string>(REGIONS[0].value);
  const [code, setCode] = useState('');
  // Which button was pressed last, so its card shows the problem.
  const [tried, setTried] = useState<'create' | 'join' | null>(null);
  const nameError = householdNameProblem(name);
  const inviteCode = parseInviteCode(code);
  const codeError = inviteCode ? null : 'An invite code has 20 letters and numbers. Check it and try again.';

  async function open(id: string, message: string) {
    await openHousehold(id);
    toast(message);
    if (adding) router.dismissTo('/');
  }

  function create() {
    setTried('create');
    const chosen = REGIONS.find((r) => r.value === region);
    if (nameError || !chosen) return;
    submit('create', async () => {
      const { data, error } = await supabase.rpc('create_household', { household_name: name.trim(), household_region: chosen.value });
      if (error) throw new Error(problemText(error));
      await open(data, 'Household created.');
    });
  }

  function join() {
    setTried('join');
    if (!inviteCode) return;
    submit('join', async () => {
      const { data, error } = await supabase.rpc('join_household_by_invite_code', { code: inviteCode });
      if (error) throw new Error(problemText(error));
      if (!data) throw new Error('No household has this invite code. Ask for the code again.');
      await open(data, 'You joined the household.');
    });
  }

  return (
    <View style={styles.page}>
      <Awning />
      <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="black" size={28} accessibilityRole="header">{adding ? 'Add a household' : 'Who are you cooking with?'}</Txt>
          <Txt color={colors.mute}>Everyone in a household shares one plan and one grocery list.</Txt>
        </View>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Start a new one</Txt>
          <Field
            label="Household name"
            value={name}
            onChangeText={setName}
            error={tried === 'create' ? (nameError ?? error) : null}
            editable={!busy}
            autoCapitalize="words"
          />
          <Select label="Region, for prices" options={REGIONS} value={region} onChange={setRegion} />
          <Button label="Create household" busyLabel="Creating…" busy={busy === 'create'} disabled={!!busy} onPress={create} />
        </View>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Join with a code</Txt>
          <Txt color={colors.mute}>Ask someone in the household for its invite code.</Txt>
          <Field
            label="Invite code"
            value={code}
            onChangeText={setCode}
            error={tried === 'join' ? (codeError ?? error) : null}
            editable={!busy}
            autoCapitalize="characters"
          />
          <Button label="Join household" busyLabel="Joining…" busy={busy === 'join'} disabled={!!busy} onPress={join} />
        </View>
        {adding ? (
          <Button variant="link" label="Back" disabled={!!busy} onPress={() => router.dismissTo('/')} />
        ) : (
          <View>
            <Txt color={colors.mute} style={styles.center}>Logged in as {user?.email}</Txt>
            <Button variant="link" label="Log out" disabled={!!busy} onPress={() => submit('out', logOut)} />
          </View>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  heading: { gap: 6 },
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  center: { textAlign: 'center' },
});

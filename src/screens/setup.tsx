import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Chips } from '@/components/chips';
import { Field } from '@/components/field';
import { Select } from '@/components/select';
import { Sheet } from '@/components/sheet';
import { Stepper } from '@/components/stepper';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { HOUSEHOLD_COLUMNS, useAccount, type Household } from '@/hooks/use-account';
import { useLoad } from '@/hooks/use-load';
import { useSubmit } from '@/hooks/use-submit';
import { LoadingScreen, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import { logOut } from '@/utils/auth';
import { REGIONS } from '@/utils/household';
import { loadFoods, type Food } from '@/utils/ingredients';
import { problemText } from '@/utils/messages';
import {
  ALLERGIES, allergyLabel, applianceLabel, APPLIANCES, OTHER, PEOPLE, pickAllergies, readCustomAllergy, setupForm, setupProblems, setupRow, toggle, type SetupForm,
} from '@/utils/setup';
import { supabase } from '@/utils/supabase';

type Props = { householdId: string; /** Nobody has finished this household's setup yet. */ first?: boolean };

/** SCR-3: the answers that every plan uses (US-3). Give it the household ID as `key` too. */
export function SetupScreen({ householdId, first = false }: Props) {
  const { householdChanged } = useAccount();
  const router = useRouter();

  // Always asks the server, so saving cannot bring back answers that another phone has changed since.
  // shortcut: two people editing at the same moment, the last save wins. Compare versions if that ever matters.
  const load = useCallback(async () => {
    const [{ data, error }, foods] = await Promise.all([
      supabase.from('households').select(HOUSEHOLD_COLUMNS).eq('id', householdId).single(),
      loadFoods(),
    ]);
    if (error) throw new Error(problemText(error));
    householdChanged(data);
    return { household: data, foods };
  }, [householdId, householdChanged]);
  const { data, problem, retry } = useLoad(load);

  if (problem) {
    return (
      <ProblemScreen problem={problem} retry={retry}>
        {first ? <Button variant="link" label="Log out" onPress={logOut} /> : <Button variant="link" label="Back" onPress={() => router.dismissTo('/')} />}
      </ProblemScreen>
    );
  }
  if (!data) return <LoadingScreen />;
  return <Form {...data} first={first} />;
}

function Form({ household, foods, first }: { household: Household; foods: Food[]; first: boolean }) {
  const { user, households, openHousehold, householdChanged } = useAccount();
  const { bottom } = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [form, setForm] = useState(() => setupForm(household));
  const [tried, setTried] = useState(false);
  const change = (part: Partial<SetupForm>) => setForm((now) => ({ ...now, ...part }));
  /** Text for another allergy. Null while its sheet is closed. */
  const [typed, setTyped] = useState<string | null>(null);
  const [typedProblem, setTypedProblem] = useState<string | null>(null);
  const found = setupProblems(form);
  const problems = tried ? found : {};
  const incomplete = Object.keys(problems).length > 0;

  function closeTyped() {
    setTyped(null);
    setTypedProblem(null);
  }

  function addTyped() {
    const { value, problem } = readCustomAllergy(typed ?? '', form.allergies);
    if (problem !== undefined) return setTypedProblem(problem);
    change({ allergies: pickAllergies(form.allergies, [...form.allergies, value]) });
    closeTyped();
    toast(`${allergyLabel(value)} added.`);
  }

  function save() {
    setTried(true);
    if (Object.keys(found).length) return;
    submit('save', async () => {
      const { data, error } = await supabase.from('households').update(setupRow(form)).eq('id', household.id).select(HOUSEHOLD_COLUMNS).single();
      if (error) throw new Error(problemText(error));
      householdChanged(data);
      toast('Setup saved.');
      if (!first) router.dismissTo('/');
    });
  }

  return (
    <View style={styles.page}>
      <Awning />
      <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="black" size={28} accessibilityRole="header">{first ? `Set up ${household.name}` : 'Edit setup'}</Txt>
          <Txt color={colors.mute}>
            {first ? 'Answer once. Every plan uses these, and you can change them later.' : 'Changes apply to everyone in the household.'}
          </Txt>
        </View>
        {first && households.length > 1 && (
          <Select
            label="Household"
            options={households.map((h) => ({ value: h.id, label: h.name }))}
            value={household.id}
            onChange={openHousehold}
          />
        )}
        <View style={styles.card}>
          <Stepper label="People eating" value={form.people} min={PEOPLE.min} max={PEOPLE.max} onChange={(people) => change({ people })} />
          <Select
            label="Region, for prices"
            options={REGIONS}
            value={form.region}
            onChange={(value) => change({ region: REGIONS.find((r) => r.value === value)?.value ?? form.region })}
          />
        </View>
        <View style={styles.card}>
          <Select
            label="What can you cook with?"
            placeholder="Add equipment"
            options={APPLIANCES}
            value={form.appliances}
            onChange={(id) => change({ appliances: toggle(form.appliances, id) })}
            error={problems.appliances}
          />
          {form.appliances.length > 0 && (
            <Chips
              removable
              label="Your equipment"
              options={form.appliances.map((id) => ({ value: id, label: applianceLabel(id), icon: 'close' }))}
              value={form.appliances}
              onChange={(appliances) => change({ appliances })}
            />
          )}
        </View>
        <View style={styles.card}>
          <Select
            label="Allergies of anyone eating"
            placeholder="Add an allergy"
            options={ALLERGIES}
            value={form.allergies}
            onChange={(id) => (id === OTHER ? setTyped('') : change({ allergies: pickAllergies(form.allergies, toggle(form.allergies, id)) }))}
            error={problems.allergies}
          />
          <Sheet visible={typed !== null} onClose={closeTyped} title="Other (custom allergy)">
            {/* Only the note scrolls, so the box and the button stay above the keyboard. */}
            <ScrollView style={styles.note} keyboardShouldPersistTaps="handled">
              <Txt color={colors.mute}>
                Pick from the list when it is there, such as Shellfish for shrimp or prawn. A typed allergy only blocks food with that word in its name.
              </Txt>
            </ScrollView>
            <Field
              label="Such as: ginger"
              accessibilityLabel="Custom allergy. Such as: ginger"
              value={typed ?? ''}
              onChangeText={(text) => {
                setTyped(text);
                setTypedProblem(null);
              }}
              onSubmitEditing={addTyped}
              submitBehavior="submit"
              returnKeyType="done"
              error={typedProblem}
            />
            <Button label="Add allergy" onPress={addTyped} />
          </Sheet>
          {form.allergies.length > 0 && (
            <Chips
              removable
              label="Chosen allergies"
              options={form.allergies.map((id) => ({ value: id, label: allergyLabel(id), icon: 'close' }))}
              value={form.allergies}
              onChange={(allergies) => change({ allergies })}
            />
          )}
          <Txt size={14} color={colors.mute}>Read the label on packaged food too. Makers change their ingredients.</Txt>
        </View>
        <View style={styles.card}>
          <Select
            label="Food you dislike (optional)"
            placeholder="Add a food"
            options={foods.filter((f) => !form.dislikes.includes(f.id)).map((f) => ({ value: f.id, label: f.name }))}
            value={null}
            onChange={(id) => change({ dislikes: [...form.dislikes, id] })}
          />
          {form.dislikes.length > 0 && (
            <Chips
              removable
              label="Left out of every plan"
              options={form.dislikes.map((id) => ({ value: id, label: foods.find((f) => f.id === id)?.name ?? id, icon: 'close' }))}
              value={form.dislikes}
              onChange={(dislikes) => change({ dislikes })}
            />
          )}
          <Txt weight="bold">Diet (optional)</Txt>
          <Field label="Such as: no pork, less salt" accessibilityLabel="Diet, optional. Such as: no pork, less salt" value={form.diet} onChangeText={(diet) => change({ diet })} error={problems.diet} editable={!busy} />
        </View>
        <View style={styles.heading}>
          {(incomplete || !!error) && (
            <Txt weight="bold" color={colors.danger} accessibilityLiveRegion="polite" style={styles.center}>
              {incomplete ? 'Some answers are missing or too long. Check the red notes above.' : error}
            </Txt>
          )}
          <Button label="Save setup" busyLabel="Saving…" busy={busy === 'save'} disabled={!!busy} onPress={save} />
        </View>
        {first ? (
          <View>
            <Txt color={colors.mute} style={styles.center}>Logged in as {user?.email}</Txt>
            <Button variant="link" label="Log out" disabled={!!busy} onPress={() => submit('out', logOut)} />
          </View>
        ) : (
          <Button variant="link" label="Back" disabled={!!busy} onPress={() => router.dismissTo('/')} />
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
  note: { flexGrow: 0, flexShrink: 1 },
  center: { textAlign: 'center' },
});

import { useState } from 'react';
import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { useToast } from '@/components/toast';
import { useAccount } from '@/hooks/use-account';
import { useSubmit } from '@/hooks/use-submit';
import { logOut, setNewPassword } from '@/utils/auth';
import { MIN_PASSWORD, newPasswordProblem } from '@/utils/credentials';

/** Shown after a reset code was accepted. */
export function NewPasswordScreen() {
  const { user, passwordSaved } = useAccount();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [tilt, setTilt] = useState(0);
  const passwordError = newPasswordProblem(password);

  return (
    <AuthScreen compact title="Set a new password" subtitle={`For ${user?.email}. Use at least ${MIN_PASSWORD} characters.`} tilt={tilt} error={error}>
      <Field
        label="New password"
        password
        value={password}
        onChangeText={setPassword}
        error={checked ? passwordError : null}
        editable={!busy}
        autoComplete="new-password"
        onFocus={() => setTilt(6)}
        onBlur={() => setTilt(0)}
      />
      <Button
        label="Save password"
        busyLabel="Saving…"
        busy={busy === 'save'}
        disabled={!!busy}
        onPress={() => {
          setChecked(true);
          if (passwordError) return;
          submit('save', async () => {
            await setNewPassword(password);
            toast('Password changed.');
            passwordSaved();
          });
        }}
      />
      <Button variant="link" label="Cancel and log out" disabled={!!busy} onPress={() => submit('out', logOut)} />
    </AuthScreen>
  );
}

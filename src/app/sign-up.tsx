import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AuthFooter, AuthScreen, GoogleButton } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { useToast } from '@/components/toast';
import { useSubmit } from '@/hooks/use-submit';
import { emailProblem, MIN_PASSWORD, newPasswordProblem } from '@/utils/credentials';
import { previewAuth } from '@/utils/preview-auth';

export default function SignUpScreen() {
  const router = useRouter();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [tilt, setTilt] = useState(0);
  const emailError = emailProblem(email);
  const passwordError = newPasswordProblem(password);

  const signUp = (name: string, withEmail?: string) =>
    submit(name, async () => {
      await previewAuth(withEmail);
      toast('Design preview: no account was created.');
    });

  return (
    <AuthScreen compact title="Create an account" subtitle={`Plan meals that fit your budget. Use a password of at least ${MIN_PASSWORD} characters.`} tilt={tilt} error={error}>
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={checked ? emailError : null}
        editable={!busy}
        keyboardType="email-address"
        autoComplete="email"
        onFocus={() => setTilt(-5)}
        onBlur={() => setTilt(0)}
      />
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
        label="Create account"
        busyLabel="Creating account…"
        busy={busy === 'email'}
        disabled={!!busy}
        onPress={() => {
          setChecked(true);
          if (!emailError && !passwordError) signUp('email', email);
        }}
      />
      <GoogleButton busy={busy === 'google'} disabled={!!busy} onPress={() => signUp('google')} />
      <AuthFooter question="Already have an account?" label="Log in" disabled={!!busy} onPress={() => router.dismissTo('/')} />
    </AuthScreen>
  );
}

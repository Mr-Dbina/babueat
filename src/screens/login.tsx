import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AuthFooter, AuthScreen, GoogleButton } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { useSubmit } from '@/hooks/use-submit';
import { logIn, logInWithGoogle } from '@/utils/auth';
import { emailProblem } from '@/utils/credentials';

export function LoginScreen() {
  const router = useRouter();
  const { busy, error, submit } = useSubmit();
  const [emailOpen, setEmailOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [tilt, setTilt] = useState(0);
  const emailError = emailProblem(email);
  const passwordError = password ? null : 'Enter your password.';

  return (
    <AuthScreen title="What’s on the list?" subtitle="Log in to BabuEat to see your groceries and what’s already in the bag." tilt={tilt} error={error}>
      <GoogleButton busy={busy === 'google'} disabled={!!busy} onPress={() => submit('google', logInWithGoogle)} />
      <Button variant="link" label={emailOpen ? 'Hide email login' : 'Use email instead'} disabled={!!busy} onPress={() => setEmailOpen(!emailOpen)} />
      {emailOpen && (
        <>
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
            label="Password"
            password
            value={password}
            onChangeText={setPassword}
            error={checked ? passwordError : null}
            editable={!busy}
            autoComplete="current-password"
            onFocus={() => setTilt(6)}
            onBlur={() => setTilt(0)}
          />
          <Button
            label="Log in"
            busyLabel="Signing in…"
            busy={busy === 'email'}
            disabled={!!busy}
            onPress={() => {
              setChecked(true);
              if (!emailError && !passwordError) submit('email', () => logIn(email, password));
            }}
          />
          <Button variant="link" label="Forgot password?" disabled={!!busy} onPress={() => router.navigate('/reset-password')} />
        </>
      )}
      <AuthFooter question="New here?" label="Create an account" disabled={!!busy} onPress={() => router.navigate('/sign-up')} />
      {__DEV__ && <Button variant="link" label="Preview the controls" onPress={() => router.navigate('/controls')} />}
    </AuthScreen>
  );
}

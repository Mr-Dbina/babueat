import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { useSubmit } from '@/hooks/use-submit';
import { emailProblem } from '@/utils/credentials';
import { previewAuth } from '@/utils/preview-auth';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { busy, error, submit } = useSubmit();
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState(false);
  const [tilt, setTilt] = useState(0);
  const emailError = emailProblem(email);
  const backToLogin = <Button variant="link" label="Back to log in" disabled={!!busy} onPress={() => router.dismissTo('/')} />;

  if (sent) {
    return (
      <AuthScreen compact title="Check your email" subtitle={`If ${email.trim()} has an account, a reset link is on its way. Design preview: nothing was sent.`}>
        <Button label="Use another email" onPress={() => setSent(false)} />
        {backToLogin}
      </AuthScreen>
    );
  }
  return (
    <AuthScreen compact title="Forgot your password?" subtitle="Enter your email and we will send you a link to set a new one." tilt={tilt} error={error}>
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
      <Button
        label="Send reset link"
        busyLabel="Sending…"
        busy={!!busy}
        onPress={() => {
          setChecked(true);
          if (emailError) return;
          submit('reset', async () => {
            await previewAuth(email);
            setSent(true);
          });
        }}
      />
      {backToLogin}
    </AuthScreen>
  );
}

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { useToast } from '@/components/toast';
import { useSubmit } from '@/hooks/use-submit';
import { sendResetCode, verifyResetCode } from '@/utils/auth';
import { cleanCode, CODE_LENGTH, codeProblem, emailProblem } from '@/utils/credentials';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { busy, error, submit } = useSubmit();
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState(false);
  const [tilt, setTilt] = useState(0);
  const emailError = emailProblem(email);

  if (sent) return <CodeStep email={email.trim()} onChangeEmail={() => setSent(false)} />;
  return (
    <AuthScreen compact title="Forgot your password?" subtitle={`Enter your email and we will send you a ${CODE_LENGTH}-digit code.`} tilt={tilt} error={error}>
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
        label="Send code"
        busyLabel="Sending…"
        busy={!!busy}
        onPress={() => {
          setChecked(true);
          if (emailError) return;
          submit('send', async () => {
            await sendResetCode(email);
            setSent(true);
          });
        }}
      />
      <Button variant="link" label="Back to log in" disabled={!!busy} onPress={() => router.dismissTo('/')} />
    </AuthScreen>
  );
}

/** A correct code logs the user in, so this screen closes and `/` shows "Set a new password". */
function CodeStep({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const { left, restart } = useCooldown();
  const [code, setCode] = useState('');
  const [checked, setChecked] = useState(false);

  return (
    <AuthScreen compact title={`Enter ${CODE_LENGTH}-digit code`} subtitle={`If ${email} has an account, we sent a code to it.`} error={error}>
      <Field
        label={`${CODE_LENGTH}-digit code`}
        value={code}
        onChangeText={(text) => setCode(cleanCode(text))}
        error={checked ? codeProblem(code) : null}
        editable={!busy}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        autoFocus
      />
      <Button
        label="Verify code"
        busyLabel="Checking…"
        busy={busy === 'verify'}
        disabled={!!busy}
        onPress={() => {
          setChecked(true);
          if (!codeProblem(code)) submit('verify', () => verifyResetCode(email, code));
        }}
      />
      <Button
        variant="light"
        label={left ? `Resend code in ${left} s` : 'Resend code'}
        busyLabel="Sending…"
        busy={busy === 'send'}
        disabled={!!busy || left > 0}
        onPress={() =>
          submit('send', async () => {
            await sendResetCode(email);
            restart();
            setCode('');
            setChecked(false);
            toast('New code sent.');
          })
        }
      />
      <Button variant="link" label="Use another email" disabled={!!busy} onPress={onChangeEmail} />
    </AuthScreen>
  );
}

// Supabase refuses a second email to the same address within a minute.
const COOLDOWN = 60;

/** Seconds left before another email can be sent. It uses the clock, because timers pause while the user reads the email. */
function useCooldown() {
  const [until, setUntil] = useState(() => Date.now() + COOLDOWN * 1000);
  const [left, setLeft] = useState(COOLDOWN);

  useEffect(() => {
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);

  const restart = () => {
    setUntil(Date.now() + COOLDOWN * 1000);
    setLeft(COOLDOWN);
  };
  return { left, restart };
}

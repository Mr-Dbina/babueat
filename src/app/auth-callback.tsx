import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { LoadingScreen } from '@/screens/status';
import { finishLink } from '@/utils/auth';
import { readLink } from '@/utils/messages';

/** Opened by the links in Supabase emails and by Google login. */
export default function AuthCallback() {
  const router = useRouter();
  const link = readLink(useLocalSearchParams<{ code?: string; error?: string; error_code?: string }>());
  const { code } = link;
  const [failed, setFailed] = useState<{ code: string; problem: string } | null>(null);
  const problem = link.problem ?? (failed && failed.code === code ? failed.problem : null);

  useEffect(() => {
    if (!code) return;
    finishLink(code).then(
      () => router.dismissTo('/'),
      (e: Error) => setFailed({ code, problem: e.message }),
    );
  }, [code, router]);

  if (!problem) return <LoadingScreen />;
  return (
    <AuthScreen compact title="That did not work" subtitle="You can go back and try again." error={problem}>
      <Button label="Continue" onPress={() => router.dismissTo('/')} />
    </AuthScreen>
  );
}

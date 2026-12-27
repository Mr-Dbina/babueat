import { useAccount } from '@/hooks/use-account';
import { HomeScreen } from '@/screens/home';
import { HouseholdScreen } from '@/screens/household';
import { LoginScreen } from '@/screens/login';
import { NewPasswordScreen } from '@/screens/new-password';
import { SetupScreen } from '@/screens/setup';
import { LoadingScreen, RetryScreen } from '@/screens/status';

/** Shows the screen that fits the account, so a login or logout anywhere changes it at once. */
export default function Index() {
  const { screen, active } = useAccount();
  switch (screen) {
    case 'login': return <LoginScreen />;
    case 'new-password': return <NewPasswordScreen />;
    case 'household': return <HouseholdScreen />;
    case 'setup': return active && <SetupScreen key={active.id} householdId={active.id} first />;
    case 'home': return <HomeScreen />;
    case 'retry': return <RetryScreen />;
    case 'loading': return <LoadingScreen />;
  }
}

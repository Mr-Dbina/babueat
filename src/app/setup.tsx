import { useAccount } from '@/hooks/use-account';
import { SetupScreen } from '@/screens/setup';

export default function EditSetup() {
  const { active } = useAccount();
  return active && <SetupScreen key={active.id} householdId={active.id} />;
}

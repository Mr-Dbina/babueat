import { useAccount } from '@/hooks/use-account';
import { PlanScreen } from '@/screens/plan';

export default function Plan() {
  const { active } = useAccount();
  return active && <PlanScreen key={active.id} householdId={active.id} />;
}

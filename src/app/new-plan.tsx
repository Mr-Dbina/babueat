import { useAccount } from '@/hooks/use-account';
import { NewPlanScreen } from '@/screens/new-plan';

export default function NewPlan() {
  const { active } = useAccount();
  return active && <NewPlanScreen key={active.id} householdId={active.id} />;
}

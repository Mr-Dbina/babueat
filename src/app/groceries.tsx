import { useAccount } from '@/hooks/use-account';
import { GroceriesScreen } from '@/screens/groceries';

export default function Groceries() {
  const { active } = useAccount();
  return active && <GroceriesScreen key={active.id} householdId={active.id} region={active.region} />;
}

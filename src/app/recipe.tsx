import { useLocalSearchParams } from 'expo-router';
import { RecipeScreen } from '@/screens/recipe';

export default function Recipe() {
  const { meal } = useLocalSearchParams<{ meal: string }>();
  return <RecipeScreen key={meal} mealId={meal} />;
}

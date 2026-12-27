import { useState } from 'react';
import { useToast } from '@/components/toast';
import { problemText } from '@/utils/messages';
import { supabase } from '@/utils/supabase';

type Meal = { id: string; dish: string; is_cut: boolean };

/** Throws the text to show when it was not saved. The client gives up after 15 seconds by itself. */
async function saveEaten({ id, dish, is_cut }: Meal, eaten_at: string | null) {
  // The dish and its version too, so a tap never marks a meal that was swapped a moment ago.
  const { data, error } = await supabase.from('plan_meals').update({ eaten_at }).match({ id, dish, is_cut }).select('id');
  if (error) throw new Error(problemText(error));
  if (!data.length) throw new Error('This meal changed. This is the new one.');
}

/** Marks meals as eaten. A tap shows at once, and goes back when the server does not save it. */
export function useEaten(onSaved: (id: string, eaten_at: string | null) => void, reload: () => void) {
  const toast = useToast();
  const [pending, setPending] = useState<Record<string, boolean>>({});

  async function mark(meal: Meal, eaten: boolean) {
    if (meal.id in pending) return;
    setPending((now) => ({ ...now, [meal.id]: eaten }));
    try {
      const eaten_at = eaten ? new Date().toISOString() : null;
      await saveEaten(meal, eaten_at);
      onSaved(meal.id, eaten_at);
    } catch (e) {
      toast(e instanceof Error ? e.message : problemText(e));
    }
    setPending(({ [meal.id]: _, ...rest }) => rest);
    // It also replaces a reload that started before this tap was saved.
    reload();
  }
  return { pending, mark };
}

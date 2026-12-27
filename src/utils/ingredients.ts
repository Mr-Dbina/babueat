import type { Database } from '@/types/database';
import { problemText } from '@/utils/messages';
import { supabase } from '@/utils/supabase';

export type Food = Pick<Database['public']['Tables']['ingredients']['Row'], 'id' | 'name' | 'unit'>;

export async function loadFoods(): Promise<Food[]> {
  const { data, error } = await supabase.from('ingredients').select('id, name, unit').order('name');
  if (error) throw new Error(problemText(error));
  return data;
}

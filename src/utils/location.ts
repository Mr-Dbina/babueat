import * as Location from 'expo-location';
import { regionOf } from '@/utils/region';
import type { Region } from '../../supabase/functions/_shared/budget.ts';

const HOUR = 3_600_000;

type Found = { region: Region; problem?: undefined } | { region?: undefined; problem: string };

/** The region the phone is in. The position stays on the phone: only the region is saved. `ask` may show Android's question. */
export async function findRegion(ask: boolean, wait: number): Promise<Found> {
  const failed = { problem: 'We could not find your location. Turn on Location on your phone and try again.' };
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<Found>((resolve) => {
    timer = setTimeout(() => resolve(failed), wait);
  });
  try {
    const permission = await (ask ? Location.requestForegroundPermissionsAsync() : Location.getForegroundPermissionsAsync());
    if (!permission.granted) return { problem: 'BabuEat may not use your location. You can allow it in the phone settings for this app.' };
    const look = async (): Promise<Found> => {
      const position = await Location.getLastKnownPositionAsync({ maxAge: HOUR }) ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      const [place] = await Location.reverseGeocodeAsync(position.coords);
      const region = place && regionOf(place);
      return region ? { region } : { problem: 'This place is not in a region we know. Your prices stay as they are.' };
    };
    return await Promise.race([look().catch(() => failed), late]);
  } catch {
    return failed;
  } finally {
    clearTimeout(timer!);
  }
}

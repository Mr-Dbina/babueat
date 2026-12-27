// Turns a place name from the phone into a region for prices. Imports only files that Node can test.
import { REGION_NAMES, type Region } from '../../supabase/functions/_shared/budget.ts';

// The provinces, then other names that phones use for the region itself.
const PLACES: Record<keyof typeof REGION_NAMES, string> = {
  NCR: 'national capital region|ncr|kalakhang maynila|manila|quezon city|makati|taguig|pasig|caloocan|pasay|paranaque|las pinas|muntinlupa|marikina|mandaluyong|malabon|navotas|pateros',
  CAR: 'abra|apayao|benguet|ifugao|kalinga|mountain province|baguio|cordillera administrative region|car',
  ILOCOS: 'ilocos norte|ilocos sur|la union|pangasinan|ilocos region',
  CAGAYAN_VALLEY: 'batanes|cagayan|isabela|nueva vizcaya|quirino',
  CENTRAL_LUZON: 'aurora|bataan|bulacan|nueva ecija|pampanga|tarlac|zambales',
  CALABARZON: 'cavite|laguna|batangas|rizal|quezon',
  MIMAROPA: 'occidental mindoro|oriental mindoro|marinduque|romblon|palawan|southwestern tagalog region',
  BICOL: 'albay|camarines norte|camarines sur|catanduanes|masbate|sorsogon|bicol region',
  WESTERN_VISAYAS: 'aklan|antique|capiz|guimaras|iloilo',
  NEGROS_ISLAND: 'negros occidental|negros oriental|siquijor|negros island region',
  CENTRAL_VISAYAS: 'bohol|cebu',
  EASTERN_VISAYAS: 'biliran|eastern samar|leyte|northern samar|samar|western samar|southern leyte',
  ZAMBOANGA: 'zamboanga del norte|zamboanga del sur|zamboanga sibugay|zamboanga city|sulu',
  NORTHERN_MINDANAO: 'bukidnon|camiguin|lanao del norte|misamis occidental|misamis oriental',
  DAVAO: 'davao de oro|compostela valley|davao del norte|davao del sur|davao occidental|davao oriental|davao city|davao region',
  SOCCSKSARGEN: 'cotabato|north cotabato|sarangani|south cotabato|sultan kudarat',
  CARAGA: 'agusan del norte|agusan del sur|dinagat islands|surigao del norte|surigao del sur',
  BANGSAMORO: 'basilan|lanao del sur|maguindanao|maguindanao del norte|maguindanao del sur|tawi-tawi|bangsamoro autonomous region in muslim mindanao|autonomous region in muslim mindanao|barmm',
};
const BY_NAME = new Map(Object.entries(PLACES).flatMap(([region, names]) =>
  [REGION_NAMES[region as keyof typeof REGION_NAMES].toLowerCase(), ...names.split('|')].map((name) => [name, region as Region] as const)));

const tidy = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^province of /, '').replace(/ province$/, '').trim();

type Place = { isoCountryCode: string | null; region: string | null; subregion: string | null; city: string | null };

/** The province first: some phones still file a province under its old region. Null outside the Philippines or for an unknown name. */
export function regionOf({ isoCountryCode, region, subregion, city }: Place): Region | null {
  if (isoCountryCode && isoCountryCode.toUpperCase() !== 'PH') return null;
  for (const name of [subregion, region, city]) {
    // "Mountain Province" is the full name of one.
    const found = name && (BY_NAME.get(name.toLowerCase()) ?? BY_NAME.get(tidy(name)));
    if (found) return found;
  }
  return null;
}

export const pricesFrom = (region: Region) =>
  region === 'PH' ? 'Your location is not set, so you see nationwide and Metro Manila prices.' : `Prices for ${REGION_NAMES[region]}, from your location.`;

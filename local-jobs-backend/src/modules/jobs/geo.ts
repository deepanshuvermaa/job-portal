import { LIMITS } from '../../domain/constants';
import { locateCity } from '../cities/repository';
import type { GeoFilter } from './repository';

interface GeoInput {
  lat?: number;
  lng?: number;
  radius_km?: number;
  city?: string;
}

/**
 * Turns a search's location inputs into one filter. An explicit point wins; otherwise a city plus a
 * radius is looked up. A city we do not know, or a city without a radius, yields no geo filter, and the
 * caller falls back to matching the city name as text.
 */
export async function resolveGeo(input: GeoInput): Promise<GeoFilter | undefined> {
  const radiusKm = input.radius_km ?? LIMITS.DEFAULT_RADIUS_KM;
  if (input.lat !== undefined && input.lng !== undefined) return { lat: input.lat, lng: input.lng, radiusKm };
  if (!input.city || input.radius_km === undefined) return undefined;
  const city = await locateCity(input.city);
  return city && { lat: city.lat, lng: city.lng, radiusKm };
}

/**
 * Validated Hubballi, Karnataka, India delivery locality presets (approximate coordinates).
 * No Bengaluru or arbitrary fallback coordinates are ever used.
 */
const HUBBALLI_BOUNDS = {
  minLat: 15.25,
  maxLat: 15.5,
  minLng: 75.0,
  maxLng: 75.25,
};

const HUBBALLI_LOCALITY_PRESETS = Object.freeze([
  { id: 'vidyanagar', name: 'Vidyanagar, Hubballi', latitude: 15.3692, longitude: 75.1217 },
  { id: 'keshwapur', name: 'Keshwapur, Hubballi', latitude: 15.3665, longitude: 75.1436 },
  { id: 'old_hubballi', name: 'Old Hubballi, Hubballi', latitude: 15.3442, longitude: 75.1342 },
  { id: 'deshpande_nagar', name: 'Deshpande Nagar, Hubballi', latitude: 15.3573, longitude: 75.1341 },
  { id: 'gokul_road', name: 'Gokul Road, Hubballi', latitude: 15.3615, longitude: 75.0848 },
  { id: 'unkal', name: 'Unkal, Hubballi', latitude: 15.3778, longitude: 75.1145 },
  { id: 'navanagar', name: 'Navanagar, Hubballi', latitude: 15.3982, longitude: 75.0754 },
  { id: 'kusugal_road', name: 'Kusugal Road, Hubballi', latitude: 15.3688, longitude: 75.1585 },
  { id: 'akshay_park', name: 'Akshay Park, Gokul Road, Hubballi', latitude: 15.3545, longitude: 75.1012 },
]);

const PRESET_MAP = new Map(HUBBALLI_LOCALITY_PRESETS.map((loc) => [loc.id, loc]));

/**
 * Resolves and validates a Hubballi delivery coordinate either from a known localityPreset
 * or from explicit latitude/longitude within the Hubballi service area.
 * Rejects missing, non-numeric, or out-of-region coordinates rather than fabricating defaults.
 *
 * @param {{ localityPreset?: string, latitude?: number|string, longitude?: number|string }} input
 * @returns {{ source: 'PRESET'|'COORDINATES', localityName: string|null, latitude: number, longitude: number, distanceNote: string }}
 */
function resolveAndValidateCustomerLocation(input = {}) {
  const distanceNote =
    'Distances are estimated straight-line Haversine distances (km) within the Hubballi service area.';

  if (input.localityPreset) {
    const key = String(input.localityPreset).trim().toLowerCase();
    const preset = PRESET_MAP.get(key) || HUBBALLI_LOCALITY_PRESETS.find((p) => p.name.toLowerCase() === key);
    if (!preset) {
      const err = new Error(`Unknown Hubballi locality preset: ${input.localityPreset}`);
      err.statusCode = 400;
      err.code = 'INVALID_HUBBALLI_PRESET';
      throw err;
    }
    return {
      source: 'PRESET',
      localityName: preset.name,
      latitude: preset.latitude,
      longitude: preset.longitude,
      distanceNote,
    };
  }

  const hasLat = input.latitude !== undefined && input.latitude !== null && input.latitude !== '';
  const hasLng = input.longitude !== undefined && input.longitude !== null && input.longitude !== '';

  if (!hasLat || !hasLng) {
    const err = new Error(
      'Delivery location is required: provide a validated Hubballi localityPreset or explicit Hubballi latitude and longitude.'
    );
    err.statusCode = 400;
    err.code = 'MISSING_DELIVERY_LOCATION';
    throw err;
  }

  const lat = Number(input.latitude);
  const lng = Number(input.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    const err = new Error('Delivery latitude and longitude must be valid finite numbers.');
    err.statusCode = 400;
    err.code = 'INVALID_COORDINATES';
    throw err;
  }

  if (
    lat < HUBBALLI_BOUNDS.minLat ||
    lat > HUBBALLI_BOUNDS.maxLat ||
    lng < HUBBALLI_BOUNDS.minLng ||
    lng > HUBBALLI_BOUNDS.maxLng
  ) {
    const err = new Error(
      `Coordinates (${lat}, ${lng}) are outside the Hubballi service area (${HUBBALLI_BOUNDS.minLat}–${HUBBALLI_BOUNDS.maxLat} N, ${HUBBALLI_BOUNDS.minLng}–${HUBBALLI_BOUNDS.maxLng} E).`
    );
    err.statusCode = 400;
    err.code = 'OUTSIDE_HUBBALLI_SERVICE_AREA';
    throw err;
  }

  return {
    source: 'COORDINATES',
    localityName: null,
    latitude: lat,
    longitude: lng,
    distanceNote,
  };
}

module.exports = {
  HUBBALLI_BOUNDS,
  HUBBALLI_LOCALITY_PRESETS,
  resolveAndValidateCustomerLocation,
};

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculates estimated straight-line geographic distance in kilometers using the Haversine formula.
 * @param {number} lat1
 * @param {number} lon1
 * @param {number} lat2
 * @param {number} lon2
 * @returns {number} Distance in km rounded to 3 decimal places
 */
function calculateHaversineKm(lat1, lon1, lat2, lon2) {
  const coordinates = [lat1, lon1, lat2, lon2].map(Number);
  if (!coordinates.every(Number.isFinite)) {
    throw new TypeError('Haversine coordinates must be finite numbers.');
  }

  const dLat = toRadians(coordinates[2] - coordinates[0]);
  const dLon = toRadians(coordinates[3] - coordinates[1]);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(coordinates[0])) *
      Math.cos(toRadians(coordinates[2])) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return Number((EARTH_RADIUS_KM * c).toFixed(3));
}

module.exports = {
  EARTH_RADIUS_KM,
  calculateHaversineKm,
};

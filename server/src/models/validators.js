export function isHttpsUrl(value) {
  return (
    typeof value === 'string' &&
    value.startsWith('https://') &&
    !/\s/.test(value) &&
    URL.parse(value) !== null
  );
}

// GeoJSON order: [longitude, latitude]
export function isLngLat(coordinates) {
  const [lng, lat] = coordinates;
  return (
    coordinates.length === 2 &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    Math.abs(lng) <= 180 &&
    Math.abs(lat) <= 90
  );
}

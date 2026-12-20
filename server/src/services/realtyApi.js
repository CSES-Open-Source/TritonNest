import { isHttpsUrl, isLngLat } from '../models/validators.js';
import { UCSD_CAMPUS } from './maps.js';

// RealtyAPI's Apartments.com provider (rentals only): https://www.realtyapi.io/docs
const BASE_URL = 'https://apartments.realtyapi.io';
const SEARCH_RADIUS_MILES = 5;
const RESULTS_PER_CALL = 500; // the API's maximum

export class RealtyApiError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.code = code;
  }
}

// One page of rentals around campus, most recently updated first. Each call costs credits.
// Returns the raw body so the caller can record the credit count before mapping it.
export async function searchRentals({ page, config, fetchImpl }) {
  const params = new URLSearchParams({
    latitude: UCSD_CAMPUS.lat,
    longitude: UCSD_CAMPUS.lng,
    radius: SEARCH_RADIUS_MILES,
    page,
    resultCount: RESULTS_PER_CALL,
    sortOrder: 'Recently_Updated',
  });
  let res;
  try {
    res = await fetchImpl(`${BASE_URL}/search/bycoordinates?${params}`, {
      headers: { 'x-realtyapi-key': config.key },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new RealtyApiError('network_error', `RealtyAPI request failed: ${err.message}`, {
      cause: err,
    });
  }
  if (res.status === 402) {
    throw new RealtyApiError('credits_exhausted', 'RealtyAPI has no credits left');
  }
  if (!res.ok) {
    const code = res.status === 429 ? 'rate_limited' : 'http_error';
    throw new RealtyApiError(code, `RealtyAPI returned HTTP ${res.status}`);
  }
  const remaining = Number.parseInt(res.headers.get('x-credits-remaining'), 10);
  return {
    body: await res.json().catch(() => null),
    creditsRemaining: Number.isNaN(remaining) ? null : remaining,
  };
}

// Shape checked against a sanitized /search/bycoordinates response (December 2026)
export function mapSearchResponse(body) {
  if (!Array.isArray(body?.searchResults) || typeof body.nextPage !== 'boolean') {
    throw new RealtyApiError('invalid_response', 'Unexpected RealtyAPI response shape');
  }
  const listings = body.searchResults.map(mapListing).filter(Boolean);
  if (body.searchResults.length && !listings.length) {
    throw new RealtyApiError('invalid_response', 'None of the RealtyAPI listings could be read');
  }
  return {
    listings,
    hasNextPage: body.nextPage,
    total: Number.isInteger(body.total) ? body.total : null,
  };
}

function mapListing(item) {
  const lat = item?.latitude;
  const lng = item?.longitude;
  if (typeof item?.listingKey !== 'string' || !item.listingKey || !isLngLat([lng, lat])) {
    return null;
  }
  return {
    source: 'apartments.com',
    externalId: item.listingKey,
    title: item.name,
    address: item.oneLineAddress,
    photos: isHttpsUrl(item.primaryImage) ? [item.primaryImage] : [],
    rent: rangeFromText(item.rentRange),
    beds: rangeFromText(item.bedRange),
    location: { type: 'Point', coordinates: [lng, lat] },
    distanceMiles: milesFromCampus(lat, lng),
  };
}

// "$2,920 - 4,135" -> {min: 2920, max: 4135}; "Studio - 3 Beds" -> {min: 0, max: 3}; "Call for Rent" -> null
function rangeFromText(text) {
  if (typeof text !== 'string') return null;
  const numbers = (
    text
      .replace(/studio/gi, '0')
      .replace(/,/g, '')
      .match(/\d+(\.\d+)?/g) ?? []
  ).map(Number);
  return numbers.length ? { min: Math.min(...numbers), max: Math.max(...numbers) } : null;
}

// Straight-line (haversine) miles, to one decimal place
function milesFromCampus(lat, lng) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const a =
    Math.sin(rad(lat - UCSD_CAMPUS.lat) / 2) ** 2 +
    Math.cos(rad(UCSD_CAMPUS.lat)) *
      Math.cos(rad(lat)) *
      Math.sin(rad(lng - UCSD_CAMPUS.lng) / 2) ** 2;
  return Math.round(2 * 3958.8 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

import { HttpError } from './error.js';

// Use with router.param('id', ...) so malformed ids get a 400 instead of a CastError
export function validateObjectId(_req, _res, next, id) {
  next(/^[0-9a-f]{24}$/i.test(id) ? undefined : new HttpError(400, 'Invalid id'));
}

export function requireBodyObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return body;
}

export function pick(source, keys) {
  const picked = {};
  for (const key of keys) {
    if (Object.hasOwn(source, key)) picked[key] = source[key];
  }
  return picked;
}

export function parseQueryNumber(value, name, { integer = false } = {}) {
  if (value === undefined || value === '') return undefined;
  const n = Number(value);
  if (
    typeof value !== 'string' ||
    !Number.isFinite(n) ||
    n < 0 ||
    (integer && !Number.isInteger(n))
  ) {
    throw new HttpError(400, `${name} must be a non-negative ${integer ? 'integer' : 'number'}`);
  }
  return n;
}

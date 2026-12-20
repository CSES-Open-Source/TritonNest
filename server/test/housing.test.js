import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { HousingListing } from '../src/models/HousingListing.js';
import { HousingSync } from '../src/models/HousingSync.js';
import {
  blockLiveFetch,
  clearTestDB,
  connectTestDB,
  disconnectTestDB,
  mockFirebaseAuth,
  tokenFor,
} from './helpers.js';

const app = createApp();
const SYNCED = new Date('2026-12-19T12:00:00Z');

let liveFetch;
before(async () => {
  mockFirebaseAuth();
  liveFetch = blockLiveFetch();
  await connectTestDB();
});
beforeEach(clearTestDB);
after(async () => {
  assert.equal(liveFetch.mock.callCount(), 0, 'reads must not call RealtyAPI');
  await disconnectTestDB();
});

let n = 0;
const seed = (extra) =>
  HousingListing.create({
    source: 'apartments.com',
    externalId: `key-${++n}`,
    location: { coordinates: [-117.22, 32.87] },
    rent: { min: 2000, max: 2500 },
    beds: { min: 1, max: 2 },
    distanceMiles: 2,
    ...extra,
  });
const get = (path) => request(app).get(path).set('Authorization', tokenFor('alice'));
const titles = async (path) => (await get(path)).body.listings.map((l) => l.title);

test('GET / returns active listings nearest first, with the last sync time', async () => {
  await HousingSync.create({ _id: 'housing', lastSuccessAt: SYNCED });
  await seed({ title: 'Far', distanceMiles: 4.5 });
  await seed({ title: 'Near', distanceMiles: 0.8 });
  await seed({ title: 'Gone', distanceMiles: 0.1, status: 'inactive' });

  const res = await get('/api/housing');
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.listings.map((l) => l.title),
    ['Near', 'Far'],
  );
  assert.equal(res.body.total, 2);
  assert.equal(res.body.lastSyncedAt, SYNCED.toISOString());
});

test('GET / filters by rent and beds, and paginates', async () => {
  const studio = { rent: { min: 1800, max: 1800 }, beds: { min: 0, max: 0 } };
  await seed({ title: 'Studio', distanceMiles: 1, ...studio });
  await seed({
    title: 'Range',
    distanceMiles: 2,
    rent: { min: 2200, max: 3400 },
    beds: { max: 3 },
  });
  await seed({ title: 'Big', distanceMiles: 3, rent: { min: 4000, max: 5000 }, beds: { max: 4 } });
  await seed({ title: 'No rent', distanceMiles: 4, rent: null });

  assert.deepEqual(await titles('/api/housing?maxRent=2000'), ['Studio']);
  assert.deepEqual(await titles('/api/housing?minRent=3000'), ['Range', 'Big']);
  assert.deepEqual(await titles('/api/housing?minBeds=3'), ['Range', 'Big']);
  assert.deepEqual(await titles('/api/housing?limit=2&page=2'), ['Big', 'No rent']);
});

test('GET / rejects invalid query values', async () => {
  for (const qs of [
    'minRent=abc',
    'minRent=3000&maxRent=1000',
    'minBeds=-1',
    'page=0',
    'limit=51',
  ]) {
    assert.equal((await get(`/api/housing?${qs}`)).status, 400, qs);
  }
});

test('GET /:id returns a listing, 404 if unknown, 400 if malformed', async () => {
  const listing = await seed({ title: 'Detail' });
  assert.equal((await get(`/api/housing/${listing._id}`)).body.title, 'Detail');
  assert.equal((await get(`/api/housing/${new mongoose.Types.ObjectId()}`)).status, 404);
  assert.equal((await get('/api/housing/nope')).status, 400);
});

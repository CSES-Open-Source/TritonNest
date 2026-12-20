import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Listing } from '../src/models/Listing.js';
import {
  clearTestDB,
  connectTestDB,
  disconnectTestDB,
  mockFirebaseAuth,
  tokenFor,
} from './helpers.js';

const app = createApp();
const alice = tokenFor('alice');
const bob = tokenFor('bob');

before(async () => {
  mockFirebaseAuth();
  await connectTestDB();
});
beforeEach(async () => {
  await clearTestDB();
  for (const token of [alice, bob]) {
    await request(app).get('/api/users/me').set('Authorization', token);
  }
});
after(disconnectTestDB);

const validListing = () => ({
  title: '1BR sublease near UTC',
  rent: 1500,
  address: '4000 Regents Park Row, La Jolla, CA',
  location: { coordinates: [-117.215, 32.873] },
  leaseStart: '2027-01-01',
  leaseEnd: '2027-06-30',
  bedrooms: 1,
});
const api = (method, path, token = alice) =>
  request(app)[method](`/api/listings${path}`).set('Authorization', token);

async function createListing(extra = {}) {
  const res = await api('post', '').send({ ...validListing(), ...extra });
  assert.equal(res.status, 201, res.body.error);
  return res.body;
}

test('POST creates a listing owned by the caller and ignores server-managed fields', async () => {
  const listing = await createListing({
    owner: new mongoose.Types.ObjectId().toString(),
    status: 'closed',
    commuteMinutes: { walk: 1 },
  });
  const me = await request(app).get('/api/users/me').set('Authorization', alice);
  assert.equal(listing.owner, me.body._id);
  assert.equal(listing.status, 'active');
  assert.equal(listing.commuteMinutes, undefined);
  assert.deepEqual(listing.location, { type: 'Point', coordinates: [-117.215, 32.873] });

  const noProfile = await api('post', '', tokenFor('newcomer')).send(validListing());
  assert.equal(noProfile.status, 400);
});

test('POST rejects invalid listings', async () => {
  for (const extra of [
    { title: undefined },
    { rent: -5 },
    { rent: 'cheap' },
    { leaseEnd: '2026-12-01' },
    { location: { coordinates: [200, 100] } },
    { location: { coordinates: [null, null] } },
    { photos: ['http://insecure.example/photo.jpg'] },
    { photos: ['https://'] },
  ]) {
    const res = await api('post', '').send({ ...validListing(), ...extra });
    assert.equal(res.status, 400, JSON.stringify(extra));
  }
  assert.equal((await api('post', '').send('not json object')).status, 400);
  assert.equal(await Listing.countDocuments(), 0);
});

test('GET / filters by rent and bedrooms and hides inactive listings', async () => {
  await createListing({ title: 'Cheap', rent: 900, bedrooms: 1 });
  await createListing({ title: 'Mid', rent: 1500, bedrooms: 2 });
  await createListing({ title: 'Pricey', rent: 2500, bedrooms: 2 });
  const closed = await createListing({ title: 'Closed', rent: 1400, bedrooms: 2 });
  await api('patch', `/${closed._id}`).send({ status: 'closed' });

  const res = await api('get', '?minRent=1000&maxRent=2000&bedrooms=2', bob);
  assert.deepEqual(
    res.body.map((l) => l.title),
    ['Mid'],
  );
  assert.equal(res.body[0].owner.displayName, 'Test alice');
  assert.equal(res.body[0].owner.email, undefined);
  assert.equal((await api('get', '', bob)).body.length, 3);
});

test('GET / rejects invalid filters', async () => {
  for (const qs of ['minRent=abc', 'maxRent=-1', 'bedrooms=1.5', 'minRent=2000&maxRent=1000']) {
    assert.equal((await api('get', `?${qs}`)).status, 400, qs);
  }
});

test('GET /:id returns the listing, 404 if unknown, 400 if malformed', async () => {
  const listing = await createListing();
  const found = await api('get', `/${listing._id}`, bob);
  assert.equal(found.body.title, listing.title);
  assert.equal(found.body.owner.email, undefined);
  assert.equal((await api('get', `/${new mongoose.Types.ObjectId()}`)).status, 404);
  assert.equal((await api('get', '/abc')).status, 400);
});

test('PATCH lets the owner update allowlisted fields and clears stale commute times', async () => {
  const listing = await createListing();
  await Listing.updateOne({ _id: listing._id }, { commuteMinutes: { walk: 30 } });

  const res = await api('patch', `/${listing._id}`).send({
    rent: 1400,
    status: 'pending',
    location: { coordinates: [-117.24, 32.86] },
    owner: new mongoose.Types.ObjectId().toString(),
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.rent, 1400);
  assert.equal(res.body.status, 'pending');
  assert.equal(res.body.owner, listing.owner);
  assert.deepEqual(res.body.location.coordinates, [-117.24, 32.86]);
  assert.equal(res.body.commuteMinutes, undefined);
});

test('PATCH rejects invalid updates', async () => {
  const listing = await createListing();
  for (const body of [{ leaseEnd: '2026-06-01' }, { status: 'sold' }, { rent: -1 }]) {
    assert.equal(
      (await api('patch', `/${listing._id}`).send(body)).status,
      400,
      JSON.stringify(body),
    );
  }
  assert.equal((await Listing.findById(listing._id)).rent, 1500);
});

test('PATCH and DELETE are forbidden for anyone but the owner', async () => {
  const listing = await createListing();
  assert.equal((await api('patch', `/${listing._id}`, bob).send({ rent: 1 })).status, 403);
  assert.equal((await api('delete', `/${listing._id}`, bob)).status, 403);
  const newcomer = tokenFor('newcomer');
  assert.equal((await api('patch', `/${listing._id}`, newcomer).send({ rent: 1 })).status, 403);
  assert.equal((await Listing.findById(listing._id)).rent, 1500);
});

test('DELETE closes the listing but keeps its record', async () => {
  const listing = await createListing();
  assert.equal((await api('delete', `/${listing._id}`)).status, 204);

  assert.deepEqual((await api('get', '', bob)).body, []);
  assert.equal((await Listing.findById(listing._id)).status, 'closed');
  const byId = await api('get', `/${listing._id}`, bob);
  assert.equal(byId.status, 200);
  assert.equal(byId.body.status, 'closed');
});

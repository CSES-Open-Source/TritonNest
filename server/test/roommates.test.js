import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { RoommateListing } from '../src/models/RoommateListing.js';
import { User } from '../src/models/User.js';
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

const validPost = () => ({
  type: 'have-room',
  title: 'Room in a 3BR near UTC',
  rent: 1200,
  neighborhood: 'UTC',
  moveInDate: '2027-01-01',
  leaseMonths: 6,
});
const api = (method, path, token = alice) =>
  request(app)[method](`/api/roommates${path}`).set('Authorization', token);

async function createPost(extra = {}, token = alice) {
  const res = await api('post', '', token).send({ ...validPost(), ...extra });
  assert.equal(res.status, 201, res.body.error);
  return res.body;
}

test('POST creates a post owned by the caller and ignores server-managed fields', async () => {
  const post = await createPost({ author: new mongoose.Types.ObjectId(), status: 'closed' });
  const me = await User.findOne({ firebaseUid: 'alice' });
  assert.equal(post.author, me._id.toString());
  assert.equal(post.status, 'active');

  const noProfile = await api('post', '', tokenFor('newcomer')).send(validPost());
  assert.equal(noProfile.status, 400);
});

test('POST rejects invalid posts', async () => {
  for (const extra of [
    { type: 'sublet' },
    { title: '' },
    { moveInDate: undefined },
    { rent: -1 },
    { leaseMonths: 0 },
    { leaseMonths: 1.5 },
  ]) {
    const res = await api('post', '').send({ ...validPost(), ...extra });
    assert.equal(res.status, 400, JSON.stringify(extra));
  }
  assert.equal(await RoommateListing.countDocuments(), 0);
});

test('GET /:id shows the author publicly', async () => {
  const post = await createPost();

  const res = await api('get', `/${post._id}`, bob);
  assert.equal(res.status, 200);
  assert.equal(res.body.author.displayName, 'Test alice');
  assert.equal(res.body.author.email, undefined);

  assert.equal((await api('get', `/${new mongoose.Types.ObjectId()}`)).status, 404);
  assert.equal((await api('get', '/nope')).status, 400);
});

test('GET / filters by type and rent and hides closed posts', async () => {
  await createPost({ title: 'Cheap room', rent: 900 });
  await createPost({ title: 'Pricey room', rent: 2000 });
  await createPost({ title: 'Looking', type: 'need-room', rent: 1000 }, bob);
  const closed = await createPost({ title: 'Closed', rent: 800 });
  await api('delete', `/${closed._id}`);

  const titles = async (qs) => (await api('get', `?${qs}`, bob)).body.map((p) => p.title);
  assert.deepEqual(await titles('type=have-room&maxRent=1000'), ['Cheap room']);
  assert.deepEqual(await titles('type=need-room'), ['Looking']);
  assert.equal((await titles('')).length, 3);

  for (const qs of ['type=sublet', 'maxRent=-5']) {
    assert.equal((await api('get', `?${qs}`)).status, 400, qs);
  }
});

test('PATCH lets only the author update allowlisted fields', async () => {
  const post = await createPost();
  const res = await api('patch', `/${post._id}`).send({
    rent: 1100,
    author: new mongoose.Types.ObjectId(),
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.rent, 1100);
  assert.equal(res.body.author, post.author);

  assert.equal((await api('patch', `/${post._id}`).send({ leaseMonths: 30 })).status, 400);
  assert.equal((await api('patch', `/${post._id}`, bob).send({ rent: 1 })).status, 403);
  assert.equal((await RoommateListing.findById(post._id)).rent, 1100);
});

test('DELETE lets only the author close the post and keeps its record', async () => {
  const post = await createPost();
  assert.equal((await api('delete', `/${post._id}`, bob)).status, 403);
  assert.equal((await api('delete', `/${post._id}`)).status, 204);

  assert.equal((await RoommateListing.findById(post._id)).status, 'closed');
  assert.deepEqual((await api('get', '')).body, []);
});

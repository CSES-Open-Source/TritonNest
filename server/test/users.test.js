import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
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

before(async () => {
  mockFirebaseAuth();
  await connectTestDB();
});
beforeEach(clearTestDB);
after(disconnectTestDB);

const getMe = (token = alice) => request(app).get('/api/users/me').set('Authorization', token);
const patchMe = (body) =>
  request(app).patch('/api/users/me').set('Authorization', alice).send(body);

test('GET /me creates the profile once', async () => {
  const first = await getMe();
  assert.equal(first.status, 200);
  assert.equal(first.body.email, 'alice@ucsd.edu');
  assert.equal((await getMe()).body._id, first.body._id);
  assert.equal(await User.countDocuments(), 1);
});

test('PATCH /me updates allowlisted fields only and creates the profile if needed', async () => {
  const res = await patchMe({
    displayName: '  Alice  ',
    major: 'Computer Science',
    email: 'someone-else@ucsd.edu',
    firebaseUid: 'stolen',
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.displayName, 'Alice');
  assert.equal(res.body.major, 'Computer Science');
  assert.equal(res.body.email, 'alice@ucsd.edu');
  assert.equal(res.body.firebaseUid, 'alice');
});

test('PATCH /me updates one preference without erasing the others, and null clears', async () => {
  await patchMe({ major: 'Math', preferences: { sleepSchedule: 'early', cleanliness: 4 } });
  const res = await patchMe({ major: null, preferences: { cleanliness: 2 } });
  assert.equal(res.status, 200);
  assert.equal(res.body.major, undefined);
  assert.deepEqual(res.body.preferences, { sleepSchedule: 'early', cleanliness: 2 });
});

test('PATCH /me rejects invalid values without saving them', async () => {
  // An invalid first update must not create the profile
  assert.equal((await patchMe({ avatarUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal(await User.countDocuments(), 0);

  await getMe();
  for (const body of [
    { displayName: 42 },
    { avatarUrl: 'javascript:alert(1)' },
    { avatarUrl: 'https://' },
    { preferences: 'early' },
    { preferences: { sleepSchedule: 'noon' } },
    { preferences: { cleanliness: 'very' } },
    ['displayName', 'Alice'],
  ]) {
    assert.equal((await patchMe(body)).status, 400, JSON.stringify(body));
  }
  const me = await User.findOne({ firebaseUid: 'alice' }).lean();
  assert.equal(me.displayName, 'Test alice');
  assert.deepEqual(me.preferences, {});
});

test('a long Google name is cut to fit, so later updates still save', async () => {
  const token = tokenFor('x'.repeat(90));
  assert.equal((await getMe(token)).body.displayName.length, 80);
  const res = await request(app).patch('/api/users/me').set('Authorization', token).send({});
  assert.equal(res.status, 200);
});

test('GET /users/:id returns public fields only', async () => {
  await patchMe({ major: 'Biology', preferences: { budgetMax: 1200 } });
  const { _id } = await User.findOne({ firebaseUid: 'alice' });
  const res = await request(app).get(`/api/users/${_id}`).set('Authorization', tokenFor('bob'));
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['_id', 'displayName', 'major']);

  const unknown = await request(app)
    .get(`/api/users/${new mongoose.Types.ObjectId()}`)
    .set('Authorization', alice);
  assert.equal(unknown.status, 404);
  assert.equal((await request(app).get('/api/users/x').set('Authorization', alice)).status, 400);
});

test('/me returns 409 when another account already has the email', async () => {
  await User.init();
  await User.create({ firebaseUid: 'old-uid', email: 'alice@ucsd.edu' });
  assert.equal((await getMe()).status, 409);
  assert.equal((await patchMe({ major: 'Math' })).status, 409);
  assert.equal(await User.countDocuments(), 1);
});

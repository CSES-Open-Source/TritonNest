import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { mockFirebaseAuth, tokenFor } from './helpers.js';

const app = createApp();
const id = '0123456789abcdef01234567';

before(mockFirebaseAuth);

test('every protected route requires a valid UCSD sign-in', async () => {
  const routes = [
    ['get', '/api/users/me'],
    ['patch', '/api/users/me'],
    ['get', `/api/users/${id}`],
    ['get', '/api/listings'],
    ['get', `/api/listings/${id}`],
    ['post', '/api/listings'],
    ['patch', `/api/listings/${id}`],
    ['delete', `/api/listings/${id}`],
    ['get', '/api/housing'],
    ['get', `/api/housing/${id}`],
    ['get', '/api/roommates'],
    ['get', `/api/roommates/${id}`],
    ['post', '/api/roommates'],
    ['patch', `/api/roommates/${id}`],
    ['delete', `/api/roommates/${id}`],
  ];
  for (const [method, path] of routes) {
    assert.equal((await request(app)[method](path)).status, 401, `${method} ${path}`);
  }

  const me = (token) => request(app).get('/api/users/me').set('Authorization', token);
  assert.equal((await me('Bearer not-a-real-token')).status, 401);
  assert.equal((await me(tokenFor('mallory', 'mallory@gmail.com'))).status, 403);
});

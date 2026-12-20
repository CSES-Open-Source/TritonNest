import { mock } from 'node:test';
import mongoose from 'mongoose';
import { getApps, initializeApp } from 'firebase-admin/app';
import { Auth } from 'firebase-admin/auth';
import { env } from '../src/config/env.js';

const DB_PREFIX = 'tritonnest-test-';

// Each test file gets its own database, dropped afterward
export async function connectTestDB() {
  try {
    await mongoose.connect(env.mongodbUri, {
      dbName: `${DB_PREFIX}${process.pid}`,
      serverSelectionTimeoutMS: 3000,
    });
  } catch (err) {
    throw new Error('Tests need MongoDB. Run `npm run db:up` or set MONGODB_TEST_URI.', {
      cause: err,
    });
  }
}

export async function clearTestDB() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export async function disconnectTestDB() {
  // Let background index builds finish, or one can recreate the database after the drop
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  if (mongoose.connection.name?.startsWith(DB_PREFIX)) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

// Replaces Firebase token verification. requireAuth still runs, including the UCSD email check.
export function mockFirebaseAuth() {
  if (!getApps().length) initializeApp({ projectId: 'tritonnest-test' });
  mock.method(Auth.prototype, 'verifyIdToken', async (token) => {
    const [prefix, uid, email] = String(token).split(':');
    if (prefix !== 'test' || !uid || !email) throw new Error('invalid token');
    return { uid, email, email_verified: true, name: `Test ${uid}` };
  });
}

export const tokenFor = (uid, email = `${uid}@ucsd.edu`) => `Bearer test:${uid}:${email}`;

// Fails any real network request so tests can't reach RealtyAPI
export function blockLiveFetch() {
  return mock.method(globalThis, 'fetch', async (url) => {
    throw new Error(`Live fetch in a test: ${url}`);
  });
}

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { HousingListing } from '../src/models/HousingListing.js';
import { HousingSync } from '../src/models/HousingSync.js';
import { refreshHousing } from '../src/services/housingSync.js';
import { mapSearchResponse } from '../src/services/realtyApi.js';
import { blockLiveFetch, clearTestDB, connectTestDB, disconnectTestDB } from './helpers.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = new Date('2026-12-20T12:00:00Z');
const at = (ms) => new Date(T0.getTime() + ms);
const config = {
  key: 'test-key',
  syncEnabled: true,
  monthlyCreditBudget: 200,
  creditsPerCall: 3,
  cycleStartDay: 1,
};

const item = (key, extra = {}) => ({
  listingKey: key,
  name: `Apartments ${key}`,
  oneLineAddress: '3535 Lebon Dr, San Diego, CA 92122',
  latitude: 32.8696,
  longitude: -117.2186,
  rentRange: '$2,400 - 3,100',
  bedRange: '1 - 2 Beds',
  ...extra,
});
// total defaults to a single-page search that returned everything
const page = (listings, nextPage = false, headers = {}, total = listings.length) => ({
  body: { message: 'Success', searchResults: listings, total, nextPage },
  headers,
});

// Answers each call with the next response; an Error simulates a network failure
function fakeFetch(...responses) {
  const fn = async (url, init) => {
    fn.calls.push({ url: new URL(url), init });
    const r = responses[fn.calls.length - 1];
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers });
  };
  fn.calls = [];
  return fn;
}

const refresh = (now, fetchImpl, overrides) =>
  refreshHousing({ now, fetchImpl, config: { ...config, ...overrides } });
const sync = () => HousingSync.findById('housing').lean();
const statusOf = async (key) => (await HousingListing.findOne({ externalId: key })).status;

let liveFetch;
before(async () => {
  liveFetch = blockLiveFetch();
  await connectTestDB();
});
beforeEach(clearTestDB);
after(async () => {
  assert.equal(liveFetch.mock.callCount(), 0);
  await disconnectTestDB();
});

test('does nothing when disabled or without a key', async () => {
  const fetchImpl = fakeFetch();
  assert.equal((await refresh(T0, fetchImpl, { syncEnabled: false })).status, 'disabled');
  assert.equal((await refresh(T0, fetchImpl, { key: '' })).status, 'disabled');
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(await sync(), null);
});

test('searches around campus, caches listings, and reserves credits', async () => {
  const fetchImpl = fakeFetch(
    page([item('a'), item('b')], true, {}, 3),
    page([item('c')], false, { 'x-credits-remaining': '241' }, 3),
  );
  const result = await refresh(T0, fetchImpl);
  assert.deepEqual(result, {
    status: 'success',
    calls: 2,
    saved: 3,
    complete: true,
    deactivated: 0,
  });

  const { url, init } = fetchImpl.calls[0];
  assert.equal(
    `${url.origin}${url.pathname}`,
    'https://apartments.realtyapi.io/search/bycoordinates',
  );
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    latitude: '32.8801',
    longitude: '-117.234',
    radius: '5',
    page: '1',
    resultCount: '500',
    sortOrder: 'Recently_Updated',
  });
  assert.equal(init.headers['x-realtyapi-key'], 'test-key');

  const a = await HousingListing.findOne({ externalId: 'a' }).lean();
  assert.deepEqual(a.rent, { min: 2400, max: 3100 });
  assert.deepEqual(a.location.coordinates, [-117.2186, 32.8696]);
  assert.equal(a.distanceMiles, 1.2);

  const s = await sync();
  assert.deepEqual([s.lastAttemptAt, s.lastSuccessAt], [T0, T0]);
  assert.equal(s.creditsUsed, 6);
  assert.equal(s.providerCreditsRemaining, 241);
});

test('makes at most two calls and only deactivates after a complete search', async () => {
  await refresh(T0, fakeFetch(page([item('old'), item('b')])));

  // Incomplete: still more pages after two calls, so 'old' stays active
  const incomplete = fakeFetch(page([item('a')], true), page([item('b')], true));
  assert.equal((await refresh(at(DAY), incomplete)).complete, false);
  assert.equal(incomplete.calls.length, 2);
  assert.equal(await statusOf('old'), 'active');

  // Complete: 'old' is missing, so it is deactivated; an empty search deactivates nothing
  assert.equal((await refresh(at(2 * DAY), fakeFetch(page([item('a')])))).deactivated, 2);
  assert.equal(await statusOf('old'), 'inactive');
  assert.equal((await refresh(at(3 * DAY), fakeFetch(page([])))).deactivated, 0);
  assert.equal(await statusOf('a'), 'active');

  // Seen again: active
  await refresh(at(4 * DAY), fakeFetch(page([item('old')])));
  assert.equal(await statusOf('old'), 'active');
});

test('keeps unmatched listings when the provider reports more results than it returned', async () => {
  await refresh(T0, fakeFetch(page([item('old'), item('a')])));

  // Like the real sample: nextPage is false, but the total exceeds the results returned
  const partial = await refresh(at(DAY), fakeFetch(page([item('a')], false, {}, 901)));
  assert.deepEqual([partial.complete, partial.deactivated], [false, 0]);
  // Without a total, completeness can't be established either
  const noTotal = await refresh(at(2 * DAY), fakeFetch(page([item('a')], false, {}, null)));
  assert.deepEqual([noTotal.complete, noTotal.deactivated], [false, 0]);
  // Repeated and unreadable results don't count toward the total
  const repeats = await refresh(
    at(3 * DAY),
    fakeFetch(
      page([item('a'), item('b')], true, {}, 4),
      page([item('b'), item('bad', { latitude: 200 })], false, {}, 4),
    ),
  );
  assert.deepEqual([repeats.saved, repeats.complete, repeats.deactivated], [2, false, 0]);
  assert.equal(await statusOf('old'), 'active');
});

test('pages that disagree on the total, or exceed it, never deactivate listings', async () => {
  await refresh(T0, fakeFetch(page([item('old'), item('a')])));

  // Page 1 counts 1000 results, page 2 only 2: the 2 saved must not count as complete
  const disagree = await refresh(
    at(DAY),
    fakeFetch(page([item('a')], true, {}, 1000), page([item('b')], false, {}, 2)),
  );
  assert.deepEqual([disagree.complete, disagree.deactivated], [false, 0]);
  const over = await refresh(at(2 * DAY), fakeFetch(page([item('a'), item('b')], false, {}, 1)));
  assert.deepEqual([over.complete, over.deactivated], [false, 0]);
  assert.equal(await statusOf('old'), 'active');
});

test('a refresh that fails to record its success deactivates nothing', async (t) => {
  await refresh(T0, fakeFetch(page([item('old')])));
  const updateOne = HousingSync.updateOne.bind(HousingSync);
  t.mock.method(HousingSync, 'updateOne', (filter, update) => {
    if (update.lastSuccessAt) throw new Error('write failed');
    return updateOne(filter, update);
  });
  t.mock.method(console, 'error', () => {});

  const result = await refresh(at(DAY), fakeFetch(page([item('new')])));
  assert.deepEqual([result.status, result.code], ['failed', 'internal_error']);
  assert.equal(await statusOf('old'), 'active');
});

test('records the credit header even when the response cannot be read', async () => {
  const unreadable = { body: { results: [] }, headers: { 'x-credits-remaining': '120' } };
  assert.equal((await refresh(T0, fakeFetch(unreadable))).code, 'invalid_response');
  assert.equal((await sync()).providerCreditsRemaining, 120);
});

test('runs at most once per 24 hours, even with concurrent instances', async () => {
  const fetchImpl = fakeFetch(page([item('a')]));
  const results = await Promise.all([refresh(T0, fetchImpl), refresh(T0, fetchImpl)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['not_due', 'success']);

  assert.equal((await refresh(at(23 * HOUR), fetchImpl)).status, 'not_due');
  assert.equal(fetchImpl.calls.length, 1);
});

test('a failed refresh keeps the cache and is not retried for 24 hours', async () => {
  await refresh(T0, fakeFetch(page([item('a')])));
  for (const [i, response] of [{ status: 500, body: {} }, { body: { results: [] } }].entries()) {
    const result = await refresh(at((i + 1) * DAY), fakeFetch(response));
    assert.equal(result.status, 'failed');
  }
  const s = await sync();
  assert.deepEqual(s.lastSuccessAt, T0);
  assert.equal(s.lastError.code, 'invalid_response');
  const a = await HousingListing.findOne({ externalId: 'a' }).lean();
  assert.equal(a.status, 'active');
  assert.deepEqual(a.lastSeenAt, T0);

  const retry = fakeFetch();
  assert.equal((await refresh(at(2 * DAY + HOUR), retry)).status, 'not_due');
  assert.equal(retry.calls.length, 0);
});

test('a failure on page 2 keeps page 1 and deactivates nothing', async () => {
  await refresh(T0, fakeFetch(page([item('old')])));
  const result = await refresh(at(DAY), fakeFetch(page([item('new')], true), new Error('reset')));
  assert.deepEqual([result.code, result.calls, result.saved], ['network_error', 2, 1]);
  assert.equal(await HousingListing.countDocuments({ status: 'active' }), 2);
  // The failed call's credits stay reserved: the provider may have charged for it
  assert.equal((await sync()).creditsUsed, 9);
});

test('stops at the credit budget and resets in the next cycle', async () => {
  const limits = { monthlyCreditBudget: 5, cycleStartDay: 15 };
  const first = fakeFetch(page([item('a')], true));
  const result = await refresh(T0, first, limits);
  assert.equal(result.code, 'budget_exhausted');
  assert.equal(first.calls.length, 1);

  const sameCycle = fakeFetch();
  assert.equal(
    (await refresh(new Date('2027-01-14T23:00:00Z'), sameCycle, limits)).code,
    'budget_exhausted',
  );
  assert.equal(sameCycle.calls.length, 0);

  const nextCycle = fakeFetch(page([]));
  assert.equal(
    (await refresh(new Date('2027-01-15T23:00:00Z'), nextCycle, limits)).status,
    'success',
  );
});

test('a 402 blocks every call for the rest of the cycle', async () => {
  const exhausted = await refresh(T0, fakeFetch({ status: 402, body: {} }));
  assert.deepEqual([exhausted.code, exhausted.calls], ['credits_exhausted', 1]);
  const blocked = fakeFetch();
  assert.equal((await refresh(at(DAY), blocked)).code, 'budget_exhausted');
  assert.equal(blocked.calls.length, 0);
});

test('keeps a 50-credit reserve by the provider count, even without the header', async () => {
  // 56 reported, then no more headers: each call is deducted (56 -> 53 -> 50). 53 still
  // allows a 3-credit call; 50 does not.
  await refresh(
    T0,
    fakeFetch(page([item('a')], true, { 'x-credits-remaining': '56' }), page([item('b')], true)),
  );
  assert.equal((await sync()).providerCreditsRemaining, 53);

  const next = fakeFetch(page([item('a')], true), page([item('b')]));
  assert.equal((await refresh(at(DAY), next)).code, 'budget_exhausted');
  assert.equal(next.calls.length, 1);
  assert.equal((await sync()).providerCreditsRemaining, 50);
});

test('the schema rejects unsafe photo URLs and invalid coordinates', async () => {
  for (const extra of [
    { photos: ['javascript:alert(1)'] },
    { photos: ['https://'] },
    { location: { coordinates: [null, null] } },
    { location: { coordinates: [-117.22] } },
  ]) {
    const listing = new HousingListing({
      source: 'apartments.com',
      externalId: 'x',
      location: { coordinates: [-117.22, 32.87] },
      ...extra,
    });
    await assert.rejects(listing.validate(), { name: 'ValidationError' }, JSON.stringify(extra));
  }
});

test('mapSearchResponse maps a real listing and skips unusable ones', () => {
  // From the sanitized sample, trimmed; unused fields are ignored
  const solazzo = {
    listingKey: '54yfywq',
    name: 'Solazzo Apartment Homes',
    oneLineAddress: '8506 Villa La Jolla Dr, La Jolla, CA 92037',
    address: { city: 'La Jolla', postalCode: '92037' },
    latitude: 32.864613,
    longitude: -117.235622,
    phone: '(858) 768-8551',
    primaryImage: 'https://images1.apartments.com/i2/example/110/image.jpg',
    bedRange: '1 - 2 Beds',
    rentRange: '$2,920 - 4,135',
    priceRange: '$2,925 - 4,140',
    amenityNames: ['Pool', 'Gym'],
  };
  const { listings } = mapSearchResponse({
    nextPage: false,
    searchResults: [
      solazzo,
      item('studio', { bedRange: 'Studio - 3 Beds', rentRange: 'Call for Rent' }),
      item('insecure', { primaryImage: 'http://x.example/1.jpg' }),
      item(''),
      item('no-coords', { latitude: null }),
      item('text-coords', { latitude: '32.8696' }),
    ],
  });
  assert.deepEqual(listings[0], {
    source: 'apartments.com',
    externalId: '54yfywq',
    title: 'Solazzo Apartment Homes',
    address: '8506 Villa La Jolla Dr, La Jolla, CA 92037',
    photos: ['https://images1.apartments.com/i2/example/110/image.jpg'],
    rent: { min: 2920, max: 4135 },
    beds: { min: 1, max: 2 },
    location: { type: 'Point', coordinates: [-117.235622, 32.864613] },
    distanceMiles: 1.1,
  });
  assert.deepEqual(listings[1].beds, { min: 0, max: 3 });
  assert.equal(listings[1].rent, null);
  assert.deepEqual(listings[2].photos, []);
  assert.equal(listings.length, 3);

  assert.throws(() => mapSearchResponse({ listings: [] }), { code: 'invalid_response' });
  assert.throws(() => mapSearchResponse({ searchResults: [{ name: 'no id' }], nextPage: false }), {
    code: 'invalid_response',
  });
});

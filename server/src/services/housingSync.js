import { env } from '../config/env.js';
import { HousingListing } from '../models/HousingListing.js';
import { HousingSync } from '../models/HousingSync.js';
import { mapSearchResponse, RealtyApiError, searchRentals } from './realtyApi.js';

// The free plan has 250 credits a month on a shared key. So a refresh runs at most once per
// 24 hours (counted from the last attempt, so failures and restarts don't retry) and makes at
// most MAX_CALLS calls, each reserving its credits first. A failed refresh never deactivates
// cached listings.
const MAX_CALLS = 2;
const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ID = 'housing';
// Credits to leave on the shared key, by the provider's x-credits-remaining count
const PROVIDER_RESERVE_CREDITS = 50;

function currentCycleStart(now, cycleStartDay) {
  const month = now.getUTCDate() >= cycleStartDay ? now.getUTCMonth() : now.getUTCMonth() - 1;
  return new Date(Date.UTC(now.getUTCFullYear(), month, cycleStartDay));
}

// Records the attempt if one is due. Atomic, so only one server instance wins.
async function claimRefresh(now) {
  const dueBefore = new Date(now.getTime() - REFRESH_INTERVAL_MS);
  try {
    return await HousingSync.findOneAndUpdate(
      { _id: ID, $or: [{ lastAttemptAt: null }, { lastAttemptAt: { $lte: dueBefore } }] },
      { $set: { lastAttemptAt: now } },
      { upsert: true, returnDocument: 'after' },
    );
  } catch (err) {
    if (err.code === 11000) return null; // exists but not due
    throw err;
  }
}

async function reserveCredits(now, config) {
  const cycleStart = currentCycleStart(now, config.cycleStartDay);
  const cost = config.creditsPerCall;
  await HousingSync.updateOne(
    { _id: ID, cycleStart: { $ne: cycleStart } },
    {
      $set: { cycleStart, creditsUsed: 0, creditsExhausted: false },
      $unset: { providerCreditsRemaining: '' },
    },
  );
  const { modifiedCount } = await HousingSync.updateOne(
    {
      _id: ID,
      creditsUsed: { $lte: config.monthlyCreditBudget - cost },
      creditsExhausted: false,
      $or: [
        { providerCreditsRemaining: null },
        { providerCreditsRemaining: { $gte: cost + PROVIDER_RESERVE_CREDITS } },
      ],
    },
    { $inc: { creditsUsed: cost } },
  );
  if (modifiedCount !== 1) return false;
  // Count the call against the last reported balance; the next header replaces it
  await HousingSync.updateOne(
    { _id: ID, providerCreditsRemaining: { $ne: null } },
    { $inc: { providerCreditsRemaining: -cost } },
  );
  return true;
}

// Returns the listings that passed validation and were saved
async function saveListings(listings, now) {
  // bulkWrite doesn't run schema validators, so check each listing first
  const valid = [];
  for (const listing of listings) {
    try {
      await new HousingListing(listing).validate();
      valid.push(listing);
    } catch {
      // Skip listings the schema rejects
    }
  }
  if (!valid.length) return valid;
  await HousingListing.bulkWrite(
    valid.map((listing) => ({
      updateOne: {
        filter: { source: listing.source, externalId: listing.externalId },
        update: { $set: { ...listing, status: 'active', lastSeenAt: now } },
        upsert: true,
      },
    })),
  );
  return valid;
}

export async function refreshHousing({
  now = new Date(),
  config = env.realtyApi,
  fetchImpl = fetch,
} = {}) {
  if (!config.syncEnabled || !config.key) return { status: 'disabled' };
  if (!(await claimRefresh(now))) return { status: 'not_due' };

  const savedIds = new Set();
  let calls = 0;
  let total = null;
  let hasNextPage = true;
  try {
    while (hasNextPage && calls < MAX_CALLS) {
      if (!(await reserveCredits(now, config))) {
        throw new RealtyApiError('budget_exhausted', 'No RealtyAPI credits left this cycle');
      }
      calls += 1;
      const { body, creditsRemaining } = await searchRentals({ page: calls, config, fetchImpl });
      // Saved before mapping, so an unreadable response can't lose the provider's count
      if (creditsRemaining !== null) {
        await HousingSync.updateOne({ _id: ID }, { providerCreditsRemaining: creditsRemaining });
      }
      const page = mapSearchResponse(body);
      for (const listing of await saveListings(page.listings, now)) {
        savedIds.add(listing.externalId);
      }
      // Pages that disagree on the total leave it unknown
      total = calls === 1 || page.total === total ? page.total : null;
      hasNextPage = page.hasNextPage;
    }

    // Complete only if every listing the provider counted was saved (repeats count once).
    // An empty result is more likely a provider problem than every rental disappearing.
    const complete = !hasNextPage && savedIds.size > 0 && savedIds.size === total;
    // Record success before deactivating, so a failed write can't deactivate listings
    await HousingSync.updateOne({ _id: ID }, { lastSuccessAt: now, $unset: { lastError: '' } });
    let deactivated = 0;
    if (complete) {
      const update = await HousingListing.updateMany(
        { status: 'active', lastSeenAt: { $lt: now } },
        { status: 'inactive' },
      );
      deactivated = update.modifiedCount;
    }
    return { status: 'success', calls, saved: savedIds.size, complete, deactivated };
  } catch (err) {
    const code = err instanceof RealtyApiError ? err.code : 'internal_error';
    if (code === 'internal_error') console.error('[housing] refresh failed:', err);
    const update = { lastError: { code, message: err.message, at: now } };
    if (code === 'credits_exhausted') update.creditsExhausted = true;
    await HousingSync.updateOne({ _id: ID }, update);
    return { status: 'failed', code, calls, saved: savedIds.size };
  }
}

// Checks hourly whether a refresh is due (a DB read, no API call unless due)
export function startHousingSync() {
  if (!env.realtyApi.syncEnabled) {
    console.log('[housing] RealtyAPI sync is off (REALTYAPI_SYNC_ENABLED=false)');
    return;
  }
  const tick = () =>
    refreshHousing()
      .then((result) => result.status !== 'not_due' && console.log('[housing] refresh:', result))
      .catch((err) => console.error('[housing] refresh check failed:', err));
  tick();
  setInterval(tick, 60 * 60 * 1000).unref();
}

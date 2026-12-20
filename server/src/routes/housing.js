import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { parseQueryNumber, validateObjectId } from '../middleware/validate.js';
import { HousingListing } from '../models/HousingListing.js';
import { HousingSync } from '../models/HousingSync.js';

// Reads the RealtyAPI cache only. services/housingSync.js refreshes it.
const router = Router();
router.param('id', validateObjectId);

// GET /api/housing?minRent=&maxRent=&minBeds=&page=&limit=, nearest first
router.get('/', requireAuth, async (req, res) => {
  const minRent = parseQueryNumber(req.query.minRent, 'minRent');
  const maxRent = parseQueryNumber(req.query.maxRent, 'maxRent');
  const minBeds = parseQueryNumber(req.query.minBeds, 'minBeds');
  const page = parseQueryNumber(req.query.page, 'page', { integer: true }) ?? 1;
  const limit = parseQueryNumber(req.query.limit, 'limit', { integer: true }) ?? 20;
  if (minRent > maxRent) throw new HttpError(400, 'minRent cannot be greater than maxRent');
  if (page < 1) throw new HttpError(400, 'page must be 1 or more');
  if (limit < 1 || limit > 50) throw new HttpError(400, 'limit must be 1 to 50');

  // Rent and beds are ranges; a listing matches if any part of its range fits
  const filter = { status: 'active' };
  if (minRent !== undefined) filter['rent.max'] = { $gte: minRent };
  if (maxRent !== undefined) filter['rent.min'] = { $lte: maxRent };
  if (minBeds !== undefined) filter['beds.max'] = { $gte: minBeds };

  const [listings, total, sync] = await Promise.all([
    HousingListing.find(filter)
      .sort({ distanceMiles: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    HousingListing.countDocuments(filter),
    HousingSync.findById('housing').select('lastSuccessAt').lean(),
  ]);
  res.json({ listings, page, limit, total, lastSyncedAt: sync?.lastSuccessAt ?? null });
});

router.get('/:id', requireAuth, async (req, res) => {
  const listing = await HousingListing.findById(req.params.id);
  if (!listing) throw new HttpError(404, 'Housing listing not found');
  res.json(listing);
});

export default router;

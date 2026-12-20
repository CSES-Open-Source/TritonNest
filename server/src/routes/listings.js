import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import {
  parseQueryNumber,
  pick,
  requireBodyObject,
  validateObjectId,
} from '../middleware/validate.js';
import { Listing } from '../models/Listing.js';
import { User } from '../models/User.js';

const router = Router();
router.param('id', validateObjectId);

const CREATE_FIELDS = [
  'title',
  'description',
  'rent',
  'address',
  'location',
  'leaseStart',
  'leaseEnd',
  'bedrooms',
  'bathrooms',
  'furnished',
  'photos',
];
const UPDATE_FIELDS = [...CREATE_FIELDS, 'status'];
const OWNER_FIELDS = 'displayName avatarUrl';

function listingInput(body, fields) {
  const input = pick(requireBodyObject(body), fields);
  if (input.location !== undefined) {
    input.location = { type: 'Point', coordinates: input.location?.coordinates };
  }
  return input;
}

async function findOwnListing(req) {
  const [listing, me] = await Promise.all([
    Listing.findById(req.params.id),
    User.findOne({ firebaseUid: req.user.uid }).select('_id'),
  ]);
  if (!listing) throw new HttpError(404, 'Listing not found');
  if (!me || !listing.owner.equals(me._id)) {
    throw new HttpError(403, 'You can only change your own listings');
  }
  return listing;
}

// GET /api/listings?maxRent=&minRent=&bedrooms=
// TODO(filters): commute time, nearby grocery/dining, geo radius
router.get('/', requireAuth, async (req, res) => {
  const minRent = parseQueryNumber(req.query.minRent, 'minRent');
  const maxRent = parseQueryNumber(req.query.maxRent, 'maxRent');
  const bedrooms = parseQueryNumber(req.query.bedrooms, 'bedrooms', { integer: true });
  if (minRent !== undefined && maxRent !== undefined && minRent > maxRent) {
    throw new HttpError(400, 'minRent cannot be greater than maxRent');
  }

  const query = { status: 'active' };
  if (minRent !== undefined || maxRent !== undefined) {
    query.rent = {};
    if (minRent !== undefined) query.rent.$gte = minRent;
    if (maxRent !== undefined) query.rent.$lte = maxRent;
  }
  if (bedrooms !== undefined) query.bedrooms = bedrooms;
  const listings = await Listing.find(query)
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('owner', OWNER_FIELDS);
  res.json(listings);
});

router.get('/:id', requireAuth, async (req, res) => {
  const listing = await Listing.findById(req.params.id).populate('owner', OWNER_FIELDS);
  if (!listing) throw new HttpError(404, 'Listing not found');
  res.json(listing);
});

router.post('/', requireAuth, async (req, res) => {
  const input = listingInput(req.body, CREATE_FIELDS);
  const owner = await User.findOne({ firebaseUid: req.user.uid });
  if (!owner) throw new HttpError(400, 'Create your profile first (GET /api/users/me)');
  const listing = await Listing.create({ ...input, owner: owner._id, status: 'active' });
  res.status(201).json(listing);
});

// PATCH /api/listings/:id: owner only
router.patch('/:id', requireAuth, async (req, res) => {
  const listing = await findOwnListing(req);
  const update = listingInput(req.body, UPDATE_FIELDS);
  listing.set(update);
  if (update.location) listing.commuteMinutes = undefined;
  await listing.save();
  res.json(listing);
});

// DELETE /api/listings/:id: owner only. Closes the listing so linked conversations still resolve.
router.delete('/:id', requireAuth, async (req, res) => {
  const listing = await findOwnListing(req);
  await Listing.updateOne({ _id: listing._id }, { $set: { status: 'closed' } });
  res.status(204).end();
});

export default router;

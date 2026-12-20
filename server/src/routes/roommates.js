import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import {
  parseQueryNumber,
  pick,
  requireBodyObject,
  validateObjectId,
} from '../middleware/validate.js';
import { RoommateListing } from '../models/RoommateListing.js';
import { User } from '../models/User.js';

const router = Router();
router.param('id', validateObjectId);

const CREATE_FIELDS = [
  'type',
  'title',
  'description',
  'rent',
  'neighborhood',
  'moveInDate',
  'leaseMonths',
];
const UPDATE_FIELDS = [...CREATE_FIELDS, 'status'];
const TYPES = RoommateListing.schema.path('type').enumValues;
const AUTHOR_FIELDS = 'displayName avatarUrl major year';

async function findOwnPost(req) {
  const [post, me] = await Promise.all([
    RoommateListing.findById(req.params.id),
    User.findOne({ firebaseUid: req.user.uid }).select('_id'),
  ]);
  if (!post) throw new HttpError(404, 'Roommate listing not found');
  if (!me || !post.author.equals(me._id)) {
    throw new HttpError(403, 'You can only change your own roommate listings');
  }
  return post;
}

// GET /api/roommates?type=&maxRent=
router.get('/', requireAuth, async (req, res) => {
  const { type } = req.query;
  const maxRent = parseQueryNumber(req.query.maxRent, 'maxRent');
  if (type !== undefined && !TYPES.includes(type)) {
    throw new HttpError(400, `type must be one of: ${TYPES.join(', ')}`);
  }

  const query = { status: 'active' };
  if (type) query.type = type;
  if (maxRent !== undefined) query.rent = { $lte: maxRent };
  const posts = await RoommateListing.find(query)
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('author', AUTHOR_FIELDS);
  res.json(posts);
});

router.get('/:id', requireAuth, async (req, res) => {
  const post = await RoommateListing.findById(req.params.id).populate('author', AUTHOR_FIELDS);
  if (!post) throw new HttpError(404, 'Roommate listing not found');
  res.json(post);
});

router.post('/', requireAuth, async (req, res) => {
  const input = pick(requireBodyObject(req.body), CREATE_FIELDS);
  const author = await User.findOne({ firebaseUid: req.user.uid });
  if (!author) throw new HttpError(400, 'Create your profile first (GET /api/users/me)');
  const post = await RoommateListing.create({ ...input, author: author._id, status: 'active' });
  res.status(201).json(post);
});

router.patch('/:id', requireAuth, async (req, res) => {
  const post = await findOwnPost(req);
  post.set(pick(requireBodyObject(req.body), UPDATE_FIELDS));
  await post.save();
  res.json(post);
});

// Closes the post instead of deleting it, like listings
router.delete('/:id', requireAuth, async (req, res) => {
  const post = await findOwnPost(req);
  await RoommateListing.updateOne({ _id: post._id }, { status: 'closed' });
  res.status(204).end();
});

export default router;

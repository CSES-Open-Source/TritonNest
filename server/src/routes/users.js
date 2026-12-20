import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { pick, requireBodyObject, validateObjectId } from '../middleware/validate.js';
import { User } from '../models/User.js';

const router = Router();
router.param('id', validateObjectId);

const PROFILE_FIELDS = ['displayName', 'avatarUrl', 'major', 'year', 'bio'];
const PREFERENCE_FIELDS = [
  'sleepSchedule',
  'cleanliness',
  'studyHabits',
  'petsAllowed',
  'guestsPolicy',
  'budgetMax',
];
const PUBLIC_FIELDS = 'displayName avatarUrl major year bio';

async function findOrCreateProfile({ uid, email, name }) {
  try {
    return await User.findOneAndUpdate(
      { firebaseUid: uid },
      // Upserts skip validation, so cut the Google name to the schema's maxlength
      { $setOnInsert: { firebaseUid: uid, email, displayName: name?.slice(0, 80) } },
      { returnDocument: 'after', upsert: true },
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Two first requests raced, or another account already has this email
    const user = await User.findOne({ firebaseUid: uid });
    if (!user) throw new HttpError(409, 'This email is already linked to another account');
    return user;
  }
}

// null clears a field. Preferences are set one at a time so the ones left out are kept.
function applyUpdate(user, body) {
  const preferences = body.preferences ?? {};
  if (typeof preferences !== 'object' || Array.isArray(preferences)) {
    throw new HttpError(400, 'preferences must be an object');
  }
  for (const [key, value] of Object.entries(pick(body, PROFILE_FIELDS))) {
    if (value !== null && typeof value !== 'string') {
      throw new HttpError(400, `${key} must be a string`);
    }
    user.set(key, value ?? undefined);
  }
  for (const [key, value] of Object.entries(pick(preferences, PREFERENCE_FIELDS))) {
    user.set(`preferences.${key}`, value ?? undefined);
  }
}

// GET /api/users/me: find or create the profile for the signed-in user
router.get('/me', requireAuth, async (req, res) => {
  res.json(await findOrCreateProfile(req.user));
});

router.patch('/me', requireAuth, async (req, res) => {
  const body = requireBodyObject(req.body);
  // Check the update on an unsaved copy first, so an invalid first update creates nothing
  const draft = new User({ firebaseUid: req.user.uid, email: req.user.email });
  applyUpdate(draft, body);
  await draft.validate();

  const user = await findOrCreateProfile(req.user);
  applyUpdate(user, body);
  await user.save();
  res.json(user);
});

// GET /api/users/:id: another student's public profile
router.get('/:id', requireAuth, async (req, res) => {
  const user = await User.findById(req.params.id).select(PUBLIC_FIELDS);
  if (!user) throw new HttpError(404, 'User not found');
  res.json(user);
});

export default router;

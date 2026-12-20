import mongoose from 'mongoose';
import { isHttpsUrl } from './validators.js';

const preferencesSchema = new mongoose.Schema(
  {
    sleepSchedule: { type: String, enum: ['early', 'flexible', 'late'] },
    cleanliness: { type: Number, min: 1, max: 5 },
    studyHabits: { type: String, enum: ['quiet', 'moderate', 'social'] },
    petsAllowed: Boolean,
    guestsPolicy: { type: String, enum: ['rarely', 'sometimes', 'often'] },
    budgetMax: { type: Number, min: 0 },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    displayName: { type: String, trim: true, maxlength: 80 },
    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
      validate: { validator: isHttpsUrl, message: 'avatarUrl must be an https URL' },
    },
    major: { type: String, trim: true, maxlength: 100 },
    year: { type: String, trim: true, maxlength: 20 },
    bio: { type: String, maxlength: 1000 },
    preferences: { type: preferencesSchema, default: {} },
  },
  { timestamps: true },
);

export const User = mongoose.model('User', userSchema);

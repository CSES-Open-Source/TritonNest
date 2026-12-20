import mongoose from 'mongoose';
import { isHttpsUrl, isLngLat } from './validators.js';

const listingSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, maxlength: 5000 },
    rent: { type: Number, required: true, min: 0 },
    address: { type: String, required: true },
    // GeoJSON point: [lng, lat]
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: isLngLat,
          message: 'location.coordinates must be [longitude, latitude]',
        },
      },
    },
    leaseStart: { type: Date, required: true },
    leaseEnd: {
      type: Date,
      required: true,
      validate: {
        validator(end) {
          return !this.leaseStart || end > this.leaseStart;
        },
        message: 'leaseEnd must be after leaseStart',
      },
    },
    bedrooms: { type: Number, min: 0 },
    bathrooms: { type: Number, min: 0 },
    furnished: Boolean,
    photos: {
      type: [String],
      validate: {
        validator: (urls) => urls.length <= 10 && urls.every(isHttpsUrl),
        message: 'photos must be at most 10 https URLs',
      },
    },
    // Cached commute info (filled by the Maps service)
    commuteMinutes: { walk: Number, bike: Number, transit: Number, drive: Number },
    status: { type: String, enum: ['active', 'pending', 'closed'], default: 'active' },
  },
  { timestamps: true },
);

listingSchema.index({ location: '2dsphere' });

export const Listing = mongoose.model('Listing', listingSchema);

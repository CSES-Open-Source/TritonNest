import mongoose from 'mongoose';
import { isHttpsUrl, isLngLat } from './validators.js';

const rangeSchema = new mongoose.Schema({ min: Number, max: Number }, { _id: false });

// Rentals imported from RealtyAPI. Student subleases live in Listing.
const housingListingSchema = new mongoose.Schema(
  {
    source: { type: String, required: true, enum: ['apartments.com'] },
    externalId: { type: String, required: true },
    title: String,
    address: String,
    photos: {
      type: [String],
      validate: {
        validator: (urls) => urls.every(isHttpsUrl),
        message: 'photos must be https URLs',
      },
    },
    rent: rangeSchema,
    beds: rangeSchema,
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
    distanceMiles: Number,
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    lastSeenAt: Date,
  },
  { timestamps: true },
);

housingListingSchema.index({ source: 1, externalId: 1 }, { unique: true });
housingListingSchema.index({ status: 1, distanceMiles: 1 });

export const HousingListing = mongoose.model('HousingListing', housingListingSchema);

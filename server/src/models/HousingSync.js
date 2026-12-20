import mongoose from 'mongoose';

// Single document (_id: 'housing') tracking the RealtyAPI refresh and credit use
const housingSyncSchema = new mongoose.Schema(
  {
    _id: String,
    lastAttemptAt: Date,
    lastSuccessAt: Date,
    lastError: { code: String, message: String, at: Date },
    cycleStart: Date,
    creditsUsed: Number,
    providerCreditsRemaining: Number,
    creditsExhausted: Boolean,
  },
  { timestamps: true },
);

export const HousingSync = mongoose.model('HousingSync', housingSyncSchema);

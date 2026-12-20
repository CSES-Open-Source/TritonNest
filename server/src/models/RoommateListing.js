import mongoose from 'mongoose';

const roommateListingSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // have-room: offering a room; need-room: looking for one
    type: { type: String, enum: ['have-room', 'need-room'], required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, maxlength: 5000 },
    // Monthly rent for have-room, maximum budget for need-room
    rent: { type: Number, required: true, min: 0 },
    neighborhood: { type: String, trim: true, maxlength: 100 },
    moveInDate: { type: Date, required: true },
    leaseMonths: {
      type: Number,
      min: 1,
      max: 24,
      validate: { validator: Number.isInteger, message: 'leaseMonths must be a whole number' },
    },
    status: { type: String, enum: ['active', 'closed'], default: 'active' },
  },
  { timestamps: true },
);

roommateListingSchema.index({ status: 1, createdAt: -1 });

export const RoommateListing = mongoose.model('RoommateListing', roommateListingSchema);

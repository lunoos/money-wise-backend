import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
    {
      name:         { type: String, required: true, trim: true },
      passwordHash: { type: String, required: true },
      relation:     { type: String, required: true },
      isAdmin:      { type: Boolean, default: false },
      // Deactivated users cannot log in; their expenses stay attributed to them.
      // Documents created before this field existed are treated as active.
      isActive:     { type: Boolean, default: true },
      // Small profile picture stored as a data URL (resized to ~192px by the frontend).
      avatar:       { type: String }
    },
    { timestamps: true }
  );

export default mongoose.model('User', userSchema);

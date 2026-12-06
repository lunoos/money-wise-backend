import mongoose from "mongoose";
import User from "../models/user.model.js";

// Loads the user from the database on every request so that role changes and
// deactivation take effect immediately, instead of trusting the 30-day session.
export const ensureAuthenticated = async (req, res, next) => {
  try {
    const userId = req.session?.userId;
    if (!userId || !mongoose.isValidObjectId(userId)) {
      return res.status(401).json({ message: "Authentication required." });
    }

    const user = await User.findById(userId);
    if (!user || user.isActive === false) {
      return req.session.destroy(() =>
        res.status(401).json({ message: "Authentication required." })
      );
    }

    req.user = user;
    next();
  } catch (err) {
    console.error("Auth middleware error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

export const requireAdmin = (req, res, next) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ message: "Admin access required." });
  }
  next();
};

export const buildUserResponse = (user) => ({
  id: user._id,
  name: user.name,
  relation: user.relation,
  isAdmin: Boolean(user.isAdmin),
  isActive: user.isActive !== false,
  avatar: user.avatar || null,
});

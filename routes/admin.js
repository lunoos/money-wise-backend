import { Router } from "express";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import { ensureAuthenticated, requireAdmin, buildUserResponse } from "../middleware/auth.js";

const router = Router();
router.use(ensureAuthenticated, requireAdmin);

const MIN_PASSWORD_LENGTH = 8;

const countOtherActiveAdmins = (excludeId) =>
  User.countDocuments({
    _id: { $ne: excludeId },
    isAdmin: true,
    isActive: { $ne: false },
  });

// GET /api/admin/users
router.get("/users", async (_req, res) => {
  const users = await User.find().sort({ createdAt: 1 });
  return res.json(users.map(buildUserResponse));
});

// POST /api/admin/users  { name, password, relation, isAdmin? }
router.post("/users", async (req, res) => {
  const { name, password, relation, isAdmin } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || typeof relation !== "string" || !relation.trim()) {
    return res.status(400).json({ message: "Name and relation are required." });
  }
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return res
      .status(400)
      .json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  }
  if (await User.exists({ name: name.trim() })) {
    return res.status(409).json({ message: "User already exists." });
  }

  const user = await User.create({
    name: name.trim(),
    relation: relation.trim(),
    passwordHash: await bcrypt.hash(password, 12),
    isAdmin: isAdmin === true,
  });
  return res.status(201).json(buildUserResponse(user));
});

// PATCH /api/admin/users/:id  { relation?, isAdmin?, isActive? }
router.patch("/users/:id", async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ message: "Invalid user id." });
  }
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: "User not found." });

  const { relation, isAdmin, isActive } = req.body ?? {};
  const isSelf = user._id.equals(req.user._id);
  const losesAdmin = isAdmin === false && user.isAdmin;
  const getsDeactivated = isActive === false && user.isActive !== false;

  if (isSelf && (losesAdmin || getsDeactivated)) {
    return res
      .status(400)
      .json({ message: "You cannot remove your own admin access or deactivate yourself." });
  }
  if ((losesAdmin || (getsDeactivated && user.isAdmin)) && (await countOtherActiveAdmins(user._id)) === 0) {
    return res.status(400).json({ message: "There must be at least one active admin." });
  }

  if (typeof relation === "string" && relation.trim()) user.relation = relation.trim();
  if (typeof isAdmin === "boolean") user.isAdmin = isAdmin;
  if (typeof isActive === "boolean") user.isActive = isActive;
  await user.save();
  return res.json(buildUserResponse(user));
});

// POST /api/admin/users/:id/reset-password  { password }
router.post("/users/:id/reset-password", async (req, res) => {
  const { id } = req.params;
  const { password } = req.body ?? {};
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ message: "Invalid user id." });
  }
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return res
      .status(400)
      .json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  }
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: "User not found." });

  user.passwordHash = await bcrypt.hash(password, 12);
  await user.save();
  return res.json({ message: "Password updated." });
});

export default router;

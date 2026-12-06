import { Router } from "express";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import Expense from "../models/expense.model.js";
import User from "../models/user.model.js";
import Config from "../models/config.model.js";
import { ensureAuthenticated, requireAdmin, buildUserResponse } from "../middleware/auth.js";

const router = Router();

const THIRTY_DAYS_MS = 1000 * 60 * 60 * 24 * 30;
const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "mw.sid";
const isProduction = process.env.NODE_ENV === "production";
const CLEAR_COOKIE_OPTIONS = {
  path: "/",
  httpOnly: true,
  sameSite: isProduction ? "none" : "lax",
  secure: isProduction,
};

const startUserSession = (req, user) =>
  new Promise((resolve, reject) => {
    req.session.regenerate((regenerateErr) => {
      if (regenerateErr) {
        return reject(regenerateErr);
      }

      const payload = buildUserResponse(user);
      req.session.userId = user._id.toString();
      req.session.user = payload;
      req.session.cookie.maxAge = THIRTY_DAYS_MS;

      req.session.save((saveErr) => {
        if (saveErr) {
          return reject(saveErr);
        }

        resolve(payload);
      });
    });
  });

router.post("/auth/login", async (req, res) => {
  const { name, email, password } = req.body;
  const identifier = name?.trim() || email?.trim();

  if (!identifier || !password) {
    return res
      .status(400)
      .json({ message: "Name and password are required." });
  }

  try {
    const user = await User.findOne({ name: identifier });
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials." });
    }

    const passwordMatch = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatch) {
      return res.status(401).json({ message: "Invalid credentials." });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: "This account has been deactivated." });
    }

    const payload = await startUserSession(req, user);
    return res.status(200).json(payload);
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.post("/auth/logout", (req, res) => {
  const finalizeLogout = () => {
    res.clearCookie(SESSION_COOKIE_NAME, CLEAR_COOKIE_OPTIONS);
    return res.status(200).json({ message: "Logged out" });
  };

  if (!req.session) {
    return finalizeLogout();
  }

  req.session.destroy((err) => {
    if (err) {
      console.error("Logout error:", err);
      return res.status(500).json({ message: "Failed to log out." });
    }

    return finalizeLogout();
  });
});

router.use(ensureAuthenticated);

// GET /api/auth/me -> current user, straight from the database
router.get("/auth/me", (req, res) => res.json(buildUserResponse(req.user)));

// --- Profile: avatar + password (any logged-in user, own account only) ---------------
const MAX_AVATAR_LENGTH = 80_000; // characters of the data URL (~60 KB); the frontend sends ~10 KB
const AVATAR_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

// PUT /api/auth/avatar  { avatar: "data:image/jpeg;base64,..." }
router.put("/auth/avatar", async (req, res) => {
  const { avatar } = req.body ?? {};
  if (typeof avatar !== "string" || !AVATAR_PATTERN.test(avatar)) {
    return res.status(400).json({ message: "Avatar must be a JPEG, PNG or WebP image." });
  }
  if (avatar.length > MAX_AVATAR_LENGTH) {
    return res.status(400).json({ message: "Image is too large. Please choose a smaller one." });
  }
  req.user.avatar = avatar;
  await req.user.save();
  return res.json(buildUserResponse(req.user));
});

// DELETE /api/auth/avatar
router.delete("/auth/avatar", async (req, res) => {
  req.user.avatar = undefined;
  await req.user.save();
  return res.json(buildUserResponse(req.user));
});

// POST /api/auth/change-password  { currentPassword, newPassword }
router.post("/auth/change-password", async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return res.status(400).json({ message: "Current and new password are required." });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ message: "New password must be at least 8 characters." });
  }
  if (!(await bcrypt.compare(currentPassword, req.user.passwordHash))) {
    return res.status(400).json({ message: "Current password is incorrect." });
  }
  req.user.passwordHash = await bcrypt.hash(newPassword, 12);
  await req.user.save();
  return res.json({ message: "Password updated." });
});

// GET /api/users -> minimal directory (id, name, avatar) so every screen can show who added
// an expense. Includes deactivated users so old expenses keep their picture. No other fields.
router.get("/users", async (_req, res) => {
  const users = await User.find().select("name avatar");
  return res.json(users.map((u) => ({ id: u._id, name: u.name, avatar: u.avatar || null })));
});

// Validates and whitelists expense fields coming from the client.
// Returns { error } or { value }. Category/subcategory/mode must exist in the
// saved config (once a config has been defined).
const validateExpense = async (body = {}, existing = null) => {
  const { category, subcategory, mode, amount, date, comments } = body;
  const text = (v) => (typeof v === "string" ? v.trim() : "");

  if (!text(category) || !text(subcategory) || !text(mode)) {
    return { error: "Category, subcategory and mode are required." };
  }
  const amountNum = Number(amount);
  if (amount === "" || amount == null || !Number.isFinite(amountNum) || amountNum <= 0) {
    return { error: "Amount must be a number greater than 0." };
  }
  const parsedDate = new Date(date);
  if (!date || Number.isNaN(parsedDate.getTime())) {
    return { error: "A valid date is required." };
  }

  // When editing, a value the expense already had is accepted even if an admin has since
  // removed it from the config, so old records can still be corrected (e.g. a comment).
  const unchangedCategory = existing && existing.category === text(category);
  const unchangedSubcategory =
    unchangedCategory && existing.subcategory === text(subcategory);
  const unchangedMode = existing && existing.mode === text(mode);

  const config = await Config.findOne();
  if (config?.categories?.length) {
    if (!unchangedCategory && !config.categories.includes(text(category))) {
      return { error: `Unknown category: ${text(category)}` };
    }
    const subs = config.subcategories?.[text(category)];
    if (!unchangedSubcategory && Array.isArray(subs) && !subs.includes(text(subcategory))) {
      return { error: `Unknown subcategory for ${text(category)}: ${text(subcategory)}` };
    }
  }
  if (!unchangedMode && config?.modes?.length && !config.modes.includes(text(mode))) {
    return { error: `Unknown payment mode: ${text(mode)}` };
  }

  return {
    value: {
      category: text(category),
      subcategory: text(subcategory),
      mode: text(mode),
      amount: amountNum,
      date: parsedDate,
      comments: typeof comments === "string" ? comments.trim() : "",
    },
  };
};

const canModify = (user, expense) =>
  user.isAdmin || (expense.createdBy && expense.createdBy.equals(user._id));

// POST /api/addExpenses  (any logged-in user; the author is recorded server-side)
router.post("/addExpenses", async (req, res) => {
  try {
    const { value, error } = await validateExpense(req.body);
    if (error) return res.status(400).json({ message: error });

    const doc = await Expense.create({
      ...value,
      createdBy: req.user._id,
      createdByName: req.user.name,
    });
    return res.status(201).json(doc);
  } catch (err) {
    console.error("Expense create error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// PUT /api/expenses/:id  (author or admin)
router.put("/expenses/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid expense id." });
    }
    const expense = await Expense.findById(req.params.id);
    if (!expense) return res.status(404).json({ message: "Expense not found" });
    if (!canModify(req.user, expense)) {
      return res.status(403).json({ message: "You can only edit your own expenses." });
    }

    const { value, error } = await validateExpense(req.body, expense);
    if (error) return res.status(400).json({ message: error });

    expense.set(value); // createdBy / createdByName are never changed here
    await expense.save();
    return res.json(expense);
  } catch (err) {
    console.error("Expense update error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// GET /api/expenses (optionally filtered by query-params)
router.get("/", async (req, res) => {
  const {
    startDate,
    endDate,
    category,
    subcategory,
    mode,
  } = req.query;

  try {
    const query = {};
    if (startDate && endDate)
      query.date = { $gte: new Date(startDate), $lte: new Date(endDate) };
    if (category && category !== "all-categories") query.category = category;
    if (subcategory && subcategory !== "all-subcategories")
      query.subcategory = subcategory;
    if (mode && mode !== "all-modes") query.mode = mode;

    const docs = await Expense.find(query).sort({ date: -1 });
    return res.json(docs);
  } catch (err) {
    console.error("Expenses fetch error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// GET /api/expenses/summary?type=weekly|monthly
router.get("/summary", async (req, res) => {
  const { type } = req.query;
  if (!["weekly", "monthly"].includes(type))
    return res.status(400).json({ error: "type must be weekly or monthly" });

  try {
    const now = new Date();
    const first =
      type === "weekly"
        ? new Date(now.setDate(now.getDate() - (now.getDay() || 7) + 1)) // Mon
        : new Date(now.getFullYear(), now.getMonth(), 1);

    const sum = await Expense.aggregate([
      { $match: { date: { $gte: first } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);

    return res.json({ total: sum[0]?.total || 0 });
  } catch (err) {
    console.error("Expenses summary error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.get("/config", async (_req, res) => {
  try {
    let config = await Config.findOne();
    if (!config) {
      config = await Config.create({});
      console.log("Created default config document");
    }

    return res.status(200).json(config);
  } catch (err) {
    console.error("Config fetch error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.put("/config", requireAdmin, async (req, res) => {
  const { categories, subcategories, modes } = req.body ?? {};
  const isStringArray = (v) => Array.isArray(v) && v.every((x) => typeof x === "string" && x.trim());
  const subsOk =
    subcategories &&
    typeof subcategories === "object" &&
    !Array.isArray(subcategories) &&
    Object.values(subcategories).every(isStringArray);

  if (!isStringArray(categories) || !isStringArray(modes) || !subsOk) {
    return res.status(400).json({
      message: "categories, modes and subcategories must be non-empty strings (subcategories: { category: string[] }).",
    });
  }

  try {
    const updatedConfig = await Config.findOneAndUpdate(
      {},
      { categories, subcategories, modes, updatedBy: req.user.name },
      { new: true, upsert: true, runValidators: true }
    );
    return res.status(200).json(updatedConfig);
  } catch (err) {
    console.error("Config update error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.get("/expenses", async (_req, res) => {
  try {
    // Oldest-first (insertion order), exactly what the API returned before roles were added:
    // the existing frontend takes the LAST 15 entries as "recent".
    const expenses = await Expense.find().sort({ createdAt: 1, _id: 1 });
    return res.status(200).json(expenses);
  } catch (err) {
    console.error("Expenses fetch error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// DELETE /api/expenses/:id  (author or admin)
router.delete("/expenses/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid expense id." });
    }
    const expense = await Expense.findById(id);
    if (!expense) {
      return res.status(404).json({ message: "Expense not found" });
    }
    if (!canModify(req.user, expense)) {
      return res.status(403).json({ message: "You can only delete your own expenses." });
    }

    await expense.deleteOne();
    return res.status(200).json({ message: "Expense deleted successfully" });
  } catch (err) {
    console.error("Expense delete error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

export default router;

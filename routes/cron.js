import { Router } from "express";
import crypto from "crypto";
import PushSubscription from "../models/pushSubscription.model.js";
import User from "../models/user.model.js";
import { pushIsConfigured, sendToSubscription } from "../lib/push.js";

const router = Router();

const secretMatches = (header) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || typeof header !== "string") return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

// GET /api/cron/reminders
// Called once a day by the scheduler (Vercel Cron sends "Authorization: Bearer $CRON_SECRET").
// Sends the daily "add today's expenses" reminder to every device of every active user.
router.get("/reminders", async (req, res) => {
  if (!secretMatches(req.get("authorization"))) {
    return res.status(401).json({ message: "Unauthorized." });
  }
  if (!pushIsConfigured()) {
    return res.status(503).json({ message: "VAPID keys are not configured." });
  }

  const activeUsers = await User.find({ isActive: { $ne: false } }).select("_id name");
  const names = new Map(activeUsers.map((u) => [String(u._id), u.name]));
  const subs = await PushSubscription.find({ user: { $in: activeUsers.map((u) => u._id) } });

  const outcome = { sent: 0, removed: 0, failed: 0 };
  for (const sub of subs) {
    const result = await sendToSubscription(sub, {
      title: "Money Wise",
      body: `Hi ${names.get(String(sub.user)) ?? ""}, did you add today's expenses?`.replace("Hi ,", "Hi,"),
      url: "/",
    });
    outcome[result] += 1;
  }
  console.log("Reminder run", outcome);
  return res.json({ devices: subs.length, ...outcome });
});

export default router;

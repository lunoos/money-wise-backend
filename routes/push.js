import { Router } from "express";
import PushSubscription from "../models/pushSubscription.model.js";
import { ensureAuthenticated } from "../middleware/auth.js";
import { pushIsConfigured, sendToSubscription } from "../lib/push.js";

const router = Router();
router.use(ensureAuthenticated);

const isValidSubscription = (s) =>
  s &&
  typeof s.endpoint === "string" &&
  s.endpoint.startsWith("https://") &&
  s.endpoint.length < 2000 &&
  typeof s.keys?.p256dh === "string" &&
  typeof s.keys?.auth === "string";

// GET /api/push/public-key  -> the VAPID public key the browser needs to subscribe
router.get("/public-key", (_req, res) => {
  if (!pushIsConfigured()) {
    return res.status(503).json({ message: "Reminders are not configured on the server." });
  }
  return res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

// POST /api/push/subscribe  { subscription }  (a PushSubscription.toJSON())
router.post("/subscribe", async (req, res) => {
  const { subscription } = req.body ?? {};
  if (!isValidSubscription(subscription)) {
    return res.status(400).json({ message: "Invalid push subscription." });
  }
  // Upsert by endpoint: if the same device was previously used by someone else, it now belongs to this user.
  await PushSubscription.findOneAndUpdate(
    { endpoint: subscription.endpoint },
    {
      user: req.user._id,
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      userAgent: String(req.get("user-agent") || "").slice(0, 200),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return res.status(201).json({ message: "Reminders turned on." });
});

// POST /api/push/unsubscribe  { endpoint }
router.post("/unsubscribe", async (req, res) => {
  const { endpoint } = req.body ?? {};
  if (typeof endpoint !== "string") {
    return res.status(400).json({ message: "Endpoint is required." });
  }
  await PushSubscription.deleteOne({ endpoint, user: req.user._id });
  return res.json({ message: "Reminders turned off." });
});

// POST /api/push/test  -> sends a test notification to the caller's own devices
router.post("/test", async (req, res) => {
  if (!pushIsConfigured()) {
    return res.status(503).json({ message: "Reminders are not configured on the server." });
  }
  const subs = await PushSubscription.find({ user: req.user._id });
  if (!subs.length) {
    return res.status(404).json({ message: "No device has reminders turned on yet." });
  }
  const results = await Promise.all(
    subs.map((s) =>
      sendToSubscription(s, {
        title: "Money Wise",
        body: "Test reminder — notifications are working.",
        url: "/",
      })
    )
  );
  return res.json({ sent: results.filter((r) => r === "sent").length, total: subs.length });
});

export default router;

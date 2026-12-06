import * as webpush from "web-push";
import PushSubscription from "../models/pushSubscription.model.js";

let configured = false;

export const pushIsConfigured = () =>
  Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

const configure = () => {
  if (configured) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@example.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  configured = true;
};

// Sends one payload to one stored subscription. Subscriptions the browser has revoked
// (404/410) are deleted. Returns "sent" | "removed" | "failed".
export const sendToSubscription = async (subscription, payload) => {
  configure();
  try {
    await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 6 } // an unread reminder is useless after 6h
    );
    return "sent";
  } catch (error) {
    if (error.statusCode === 404 || error.statusCode === 410) {
      await PushSubscription.deleteOne({ _id: subscription._id });
      return "removed";
    }
    console.error("Push failed", error.statusCode, error.body?.slice?.(0, 200));
    return "failed";
  }
};

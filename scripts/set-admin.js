// Promote an existing user to admin (one-off bootstrap).
//   node scripts/set-admin.js Mahendar
// Reads MONGODB_URI from the environment / .env. Safe to run more than once.
import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "../models/user.model.js";

dotenv.config();
const name = process.argv[2];
if (!name) {
  console.error("Usage: node scripts/set-admin.js <user name>");
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
const user = await User.findOne({ name });
if (!user) {
  console.error(`No user named "${name}". Existing users: ${(await User.find()).map((u) => u.name).join(", ")}`);
  await mongoose.disconnect();
  process.exit(1);
}
user.isAdmin = true;
user.isActive = true;
await user.save();
console.log(`✅  ${user.name} is now an admin.`);
await mongoose.disconnect();

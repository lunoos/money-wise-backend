// Attribute every expense that has no author yet to one existing user.
//   node scripts/migrate-legacy-expenses.js Mahendar            -> DRY RUN (changes nothing)
//   node scripts/migrate-legacy-expenses.js Mahendar --apply    -> writes the change
// Only documents WITHOUT createdBy are touched, so it is safe to run again.
// It writes through the raw collection so `updatedAt` on your old expenses is not changed.
import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "../models/user.model.js";
import Expense from "../models/expense.model.js";

dotenv.config();
const [name, ...flags] = process.argv.slice(2);
const apply = flags.includes("--apply");
if (!name) {
  console.error("Usage: node scripts/migrate-legacy-expenses.js <user name> [--apply]");
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
const owner = await User.findOne({ name });
if (!owner) {
  console.error(`No user named "${name}". Existing users: ${(await User.find()).map((u) => u.name).join(", ")}`);
  await mongoose.disconnect();
  process.exit(1);
}

const filter = { createdBy: { $exists: false } };
const total = await Expense.countDocuments();
const pending = await Expense.countDocuments(filter);
console.log(`Expenses total: ${total} | without an author: ${pending} | will be attributed to: ${owner.name}`);

if (!apply) {
  console.log("DRY RUN - nothing was changed. Re-run with --apply to write.");
} else {
  const res = await Expense.collection.updateMany(filter, {
    $set: { createdBy: owner._id, createdByName: owner.name },
  });
  const left = await Expense.countDocuments(filter);
  console.log(`✅  Updated ${res.modifiedCount} expenses. Still without an author: ${left}.`);
}
await mongoose.disconnect();

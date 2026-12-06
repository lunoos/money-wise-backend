// Create the first admin account (one-off bootstrap). Refuses to overwrite an existing user.
//   node scripts/create-admin.js Mahendar self
// You are asked for the password (hidden, typed twice); it is never put in shell history.
// For non-interactive use only, ADMIN_PASSWORD may be set in the environment.
import mongoose from "mongoose";
import dotenv from "dotenv";
import bcrypt from "bcrypt";
import readline from "node:readline";
import User from "../models/user.model.js";

dotenv.config();
const [name, relation = "admin"] = process.argv.slice(2);
if (!name) {
  console.error("Usage: node scripts/create-admin.js <name> [relation]");
  process.exit(1);
}

const askHidden = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const write = rl._writeToOutput;
    process.stdout.write(question);
    rl._writeToOutput = () => {}; // do not echo what is typed
    rl.question("", (answer) => {
      rl._writeToOutput = write;
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  password = await askHidden("Password (min 8 characters): ");
  const again = await askHidden("Repeat password: ");
  if (password !== again) {
    console.error("Passwords do not match.");
    process.exit(1);
  }
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
if (await User.exists({ name })) {
  console.error(`A user named "${name}" already exists. Nothing was changed.`);
  await mongoose.disconnect();
  process.exit(1);
}
const user = await User.create({
  name,
  relation,
  passwordHash: await bcrypt.hash(password, 12),
  isAdmin: true,
});
console.log(`✅  Admin "${user.name}" created. You can log in now.`);
await mongoose.disconnect();

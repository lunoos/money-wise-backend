// models/expense.model.js
import mongoose from "mongoose";

const ExpenseSchema = new mongoose.Schema(
  {
    category: { type: String, required: true },
    subcategory: { type: String, required: true },
    mode: { type: String, required: true },
    amount: { type: Number, required: true },
    date: { type: Date,   required: true },
    comments: String,
    // Who added the expense. Optional so pre-existing expenses stay valid until migrated.
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    createdByName: String,
  },
  { timestamps: true }
);

export default mongoose.model("Expense", ExpenseSchema);

const mongoose = require("mongoose");

const complaintSchema = new mongoose.Schema({
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    customerEmail: { type: String, required: true },
    subject: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    aboutRole: { type: String, enum: ["mechanic", "deliveryBoy", "order", "platform"], required: true },
    repairRequest: { type: mongoose.Schema.Types.ObjectId, ref: "ServiceRequest" },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    status: { type: String, enum: ["Open", "In review", "Resolved"], default: "Open" },
    adminNote: { type: String, default: "" }
}, { timestamps: true });

module.exports = mongoose.model("Complaint", complaintSchema);

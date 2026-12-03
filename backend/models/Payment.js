const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema({
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    orders: [{ type: mongoose.Schema.Types.ObjectId, ref: "Order" }],
    repairRequest: { type: mongoose.Schema.Types.ObjectId, ref: "ServiceRequest" },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "INR" },
    method: { type: String, enum: ["COD", "Razorpay"], required: true },
    status: { type: String, enum: ["Pending", "Paid", "Failed", "Refunded", "Cancelled"], default: "Pending" },
    providerOrderId: { type: String, default: "" },
    providerPaymentId: { type: String, default: "" },
    verificationClaimedAt: { type: Date },
    lineItems: [{
        partName: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
        price: { type: Number, required: true, min: 0 }
    }],
    deliveryAddress: { type: String, default: "" }
}, { timestamps: true });

module.exports = mongoose.model("Payment", paymentSchema);

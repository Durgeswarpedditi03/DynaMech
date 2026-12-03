const mongoose = require("mongoose");

const ratingSchema = new mongoose.Schema({
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    workerType: { type: String, enum: ["mechanic", "deliveryBoy"], required: true },
    worker: { type: mongoose.Schema.Types.ObjectId, required: true },
    repairRequest: { type: mongoose.Schema.Types.ObjectId, ref: "ServiceRequest" },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    rating: { type: Number, min: 1, max: 5, required: true },
    review: { type: String, maxlength: 1000, default: "" }
}, { timestamps: true });

module.exports = mongoose.model("Rating", ratingSchema);

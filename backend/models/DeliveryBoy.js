const mongoose = require("mongoose");

const deliveryBoySchema = new mongoose.Schema({
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    phone: { type: String, required: true },
    address: { type: String, required: true },
    profilePhoto: { type: String, required: true },
    identityDocument: { type: String, required: true },
    drivingLicence: { type: String, required: true },
    vehicleDocument: { type: String, required: true },
    vehicleDetails: {
        type: String,
        required: true
    },
    approvalStatus: {
        type: String,
        enum: ["Pending", "Approved", "Rejected"],
        default: "Pending"
    },
    rejectionReason: { type: String, default: "" },
    available: { type: Boolean, default: false },
    rating: { type: Number, default: 0 },
    completedDeliveries: { type: Number, default: 0 },
    currentLocation: {
        latitude: { type: Number },
        longitude: { type: Number },
        updatedAt: { type: Date }
    },
    passwordResetToken: { type: String },
    passwordResetExpires: { type: Date }
}, { timestamps: true });

module.exports = mongoose.model("DeliveryBoy", deliveryBoySchema);

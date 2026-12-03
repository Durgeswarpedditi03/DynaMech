const mongoose = require("mongoose");

const serviceRequestSchema = new mongoose.Schema({
    customerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    },

    customerEmail: {
        type: String,
        required: true
    },

    vehicleId: {
        type: mongoose.Schema.Types.ObjectId
    },

    vehicle: {
        type: String,
        required: true
    },

    vehicleType: {
        type: String,
        required: true
    },

    category: {
        type: String
    },

    problem: {
        type: String,
        required: true
    },

    urgency: {
        type: String,
        enum: ["Routine", "Urgent", "Critical"],
        default: "Routine"
    },

    problemImages: {
        type: [String],
        default: []
    },

    location: {
        type: String,
        required: true
    },

    status: {
        type: String,
        enum: [
            "Pending", "Assigned", "Accepted", "Rejected",
            "Mechanic on the way", "Mechanic arrived",
            "Repair in progress", "Completed", "Cancelled"
        ],
        default: "Pending"
    },

    assignedMechanic: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Mechanic"
    },

    statusHistory: {
        type: [{
            status: { type: String, required: true },
            note: { type: String, default: "" },
            updatedAt: { type: Date, default: Date.now }
        }],
        default: []
    },

    mechanicLocation: {
        latitude: { type: Number },
        longitude: { type: Number },
        updatedAt: { type: Date }
    },

    repairPlan: {
        type: String,
        enum: ["On-site repair", "Workshop or towing required", "To be assessed"],
        default: "To be assessed"
    },

    estimatedTime: {
        type: String,
        default: "To be confirmed by mechanic"
    },

    estimatedCost: {
        type: Number,
        min: 0
    },

    paymentStatus: {
        type: String,
        enum: ["Not required", "Pending", "Paid"],
        default: "Not required"
    },

    paymentMethod: {
        type: String,
        enum: ["COD", "Razorpay"]
    },

    paymentReference: {
        type: String,
        default: ""
    }
}, { timestamps: true });

const ServiceRequest = mongoose.model(
    "ServiceRequest",
    serviceRequestSchema
);

module.exports = ServiceRequest;
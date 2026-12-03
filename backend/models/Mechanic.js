const mongoose = require("mongoose");

const mechanicSchema = new mongoose.Schema({

    // Mechanic basic details
    name: {
        type: String,
        required: true
    },

    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },

    password: {
        type: String,
        required: true
    },

    phone: { type: String, default: "" },
    address: { type: String, default: "" },
    profilePhoto: { type: String, default: "" },
    identityDocument: { type: String, default: "" },
    certificates: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    experienceYears: { type: Number, default: 0 },
    approvalStatus: {
        type: String,
        enum: ["Pending", "Approved", "Rejected"],
        default: "Pending"
    },
    rejectionReason: { type: String, default: "" },
    currentLocation: {
        latitude: { type: Number },
        longitude: { type: Number },
        updatedAt: { type: Date }
    },

    // Vehicle types the mechanic can repair
    vehicleTypes: {
        type: [String],
        default: []
    },


    // Mechanic location
    location: {
        type: String,
        default: ""
    },


    // Mechanic availability
    available: {
        type: Boolean,
        default: false
    },


    // Mechanic verification by admin
    verified: {
        type: Boolean,
        default: false
    },


    // Mechanic rating
    rating: {
        type: Number,
        default: 0
    },


    // Number of completed jobs
    completedJobs: {
        type: Number,
        default: 0
    },

    passwordResetToken: { type: String },
    passwordResetExpires: { type: Date }

}, { timestamps: true });

const Mechanic = mongoose.model(
    "Mechanic",
    mechanicSchema
);

module.exports = Mechanic;
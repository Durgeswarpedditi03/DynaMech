const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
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

    role: {
        type: String,
        default: "customer"
    },

    phone: {
        type: String,
        default: ""
    },

    active: {
        type: Boolean,
        default: true
    },

    vehicles: [{
        name: { type: String, required: true },
        model: { type: String, required: true },
        registrationNumber: { type: String, required: true },
        vehicleType: { type: String, enum: ["Bike", "Car"], required: true }
    }],

    passwordResetToken: {
        type: String
    },

    passwordResetExpires: {
        type: Date
    }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);

module.exports = User;
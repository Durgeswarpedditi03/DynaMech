const mongoose = require("mongoose");


// ==================== Order Schema ====================

const orderSchema = new mongoose.Schema({

    // Customer email
    customerEmail: {
        type: String,
        required: true
    },

    customerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    },

    sparePart: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "SparePart"
    },

    // Spare part name
    partName: {
        type: String,
        required: true
    },

    // Price of one part
    price: {
        type: Number,
        required: true
    },

    // Number of parts ordered
    quantity: {
        type: Number,
        required: true
    },

    // Total order price
    totalPrice: {
        type: Number,
        required: true
    },

    // Order status
    status: {
        type: String,
        enum: [
            "Pending", "Confirmed", "Delivery boy assigned", "Accepted",
            "Picked up", "Out for delivery", "Delivered", "Cancelled"
        ],
        default: "Pending"
    },

    deliveryAddress: { type: String, default: "" },
    assignedDeliveryBoy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "DeliveryBoy"
    },
    paymentMethod: {
        type: String,
        enum: ["COD", "Razorpay"],
        default: "COD"
    },
    paymentStatus: {
        type: String,
        enum: ["Pending", "Paid", "Failed", "Refunded"],
        default: "Pending"
    },
    paymentReference: { type: String, default: "" },
    statusHistory: {
        type: [{
            status: { type: String, required: true },
            note: { type: String, default: "" },
            updatedAt: { type: Date, default: Date.now }
        }],
        default: []
    },
    deliveryLocation: {
        latitude: { type: Number },
        longitude: { type: Number },
        updatedAt: { type: Date }
    }

}, { timestamps: true });


// ==================== Order Model ====================

const Order = mongoose.model(
    "Order",
    orderSchema
);


module.exports = Order;
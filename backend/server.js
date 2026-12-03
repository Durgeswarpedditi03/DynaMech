require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const cors = require("cors");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const multer = require("multer");
const nodemailer = require("nodemailer");

const User = require("./models/User");
const ServiceRequest = require("./models/ServiceRequest");
const SparePart = require("./models/SparePart");
const Order = require("./models/Order");
const Admin = require("./models/Admin");
const Mechanic = require("./models/Mechanic");
const DeliveryBoy = require("./models/DeliveryBoy");
const Rating = require("./models/Rating");
const Complaint = require("./models/Complaint");
const Payment = require("./models/Payment");
const {
    assertJwtSecret,
    authenticateToken,
    createAuthToken,
    requireCustomer,
    requireAdmin,
    requireRole
} = require("./auth");

const app = express();
const privateUploadDirectory = path.join(__dirname, "private_uploads");
fs.mkdirSync(privateUploadDirectory, { recursive: true });

const allowedDocumentTypes = new Map([
    [".jpg", "image/jpeg"],
    [".jpeg", "image/jpeg"],
    [".png", "image/png"],
    [".webp", "image/webp"],
    [".pdf", "application/pdf"]
]);

const workerUpload = multer({
    storage: multer.diskStorage({
        destination: privateUploadDirectory,
        filename: (_req, file, callback) => {
            callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
        }
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 8 },
    fileFilter: (_req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();
        const isImage = file.mimetype.startsWith("image/");
        if (
            allowedDocumentTypes.get(extension) !== file.mimetype ||
            (file.fieldname === "profilePhoto" && !isImage)
        ) {
            return callback(new Error("Upload a JPG, PNG, WEBP, or PDF file"));
        }
        return callback(null, true);
    }
}).fields([
    { name: "profilePhoto", maxCount: 1 },
    { name: "identityDocument", maxCount: 1 },
    { name: "certificates", maxCount: 4 },
    { name: "drivingLicence", maxCount: 1 },
    { name: "vehicleDocument", maxCount: 1 }
]);

function workerModel(role) {
    if (role === "mechanic") return Mechanic;
    if (role === "deliveryBoy") return DeliveryBoy;
    return null;
}

function getUploadedFilename(files, key) {
    return files?.[key]?.[0]?.filename || "";
}

function removeUploadedFiles(files) {
    for (const file of Object.values(files || {}).flat()) {
        fs.promises.unlink(file.path).catch((error) => {
            if (error.code !== "ENOENT") console.error("Could not remove rejected upload", error);
        });
    }
}

async function findAccountByEmail(email) {
    const [customer, mechanic, deliveryBoy, admin] = await Promise.all([
        User.findOne({ email }),
        Mechanic.findOne({ email }),
        DeliveryBoy.findOne({ email }),
        Admin.findOne({ email })
    ]);
    return customer || mechanic || deliveryBoy || admin;
}

function createMailer() {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
    if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD) return null;

    return nodemailer.createTransport({
        host: SMTP_HOST,
        port: Number(SMTP_PORT),
        secure: Number(SMTP_PORT) === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASSWORD }
    });
}

function getAccountModel(role) {
    if (role === "customer") return User;
    if (role === "mechanic") return Mechanic;
    if (role === "deliveryBoy") return DeliveryBoy;
    if (role === "admin") return Admin;
    return null;
}

async function requireActiveCustomer(req, res, next) {
    try {
        const customer = await User.exists({ _id: req.authUser.id, active: true });
        if (!customer) return res.status(403).json({ message: "Customer account is inactive" });
        return next();
    } catch (error) {
        console.error("Customer access check failed", error);
        return res.status(500).json({ message: "Could not verify customer account" });
    }
}

function requireActiveCustomerWhenApplicable(req, res, next) {
    if (req.authUser.role !== "customer") return next();
    return requireActiveCustomer(req, res, next);
}

function validCartItems(items) {
    return Array.isArray(items) && items.length > 0 && items.every((item) =>
        item && typeof item.partName === "string" && item.partName.trim() &&
        Number.isInteger(item.quantity) && item.quantity > 0
    );
}

async function createCheckoutOrders(customer, lineItems, deliveryAddress, paymentMethod, paymentStatus, paymentReference = "") {
    const updatedParts = [];
    const createdOrders = [];
    try {
        for (const item of lineItems) {
            const sparePart = await SparePart.findOne({ partName: item.partName });
            if (!sparePart) {
                const error = new Error(`Spare part not found: ${item.partName}`);
                error.status = 404;
                throw error;
            }
            const stockUpdate = await SparePart.updateOne(
                { _id: sparePart._id, quantity: { $gte: item.quantity } },
                { $inc: { quantity: -item.quantity } }
            );
            if (stockUpdate.modifiedCount !== 1) {
                const error = new Error(`Not enough stock available for ${sparePart.partName}`);
                error.status = 400;
                throw error;
            }
            updatedParts.push({ partId: sparePart._id, quantity: item.quantity });
            const unitPrice = paymentMethod === "Razorpay" && Number.isFinite(item.price)
                ? item.price
                : sparePart.price;
            const order = await Order.create({
                customerId: customer._id,
                customerEmail: customer.email,
                sparePart: sparePart._id,
                partName: sparePart.partName,
                price: unitPrice,
                quantity: item.quantity,
                totalPrice: unitPrice * item.quantity,
                deliveryAddress,
                paymentMethod,
                paymentStatus,
                paymentReference,
                statusHistory: [{ status: "Pending", note: "Order placed by customer" }]
            });
            createdOrders.push(order);
        }
        return createdOrders;
    } catch (error) {
        if (createdOrders.length) await Order.deleteMany({ _id: { $in: createdOrders.map((order) => order._id) } });
        for (const updatedPart of updatedParts) {
            await SparePart.updateOne(
                { _id: updatedPart.partId },
                { $inc: { quantity: updatedPart.quantity } }
            );
        }
        throw error;
    }
}

async function restoreCheckoutOrders(orders) {
    if (!orders.length) return;
    await Order.deleteMany({ _id: { $in: orders.map((order) => order._id) } });
    const restoredStockById = new Map();
    const restoredStockByName = new Map();
    for (const order of orders) {
        if (order.sparePart) {
            const id = order.sparePart.toString();
            restoredStockById.set(id, (restoredStockById.get(id) || 0) + order.quantity);
        } else {
            restoredStockByName.set(order.partName, (restoredStockByName.get(order.partName) || 0) + order.quantity);
        }
    }
    for (const [id, quantity] of restoredStockById) {
        await SparePart.updateOne({ _id: id }, { $inc: { quantity } });
    }
    for (const [partName, quantity] of restoredStockByName) {
        await SparePart.updateOne({ partName }, { $inc: { quantity } });
    }
}

const bikeSparePartNames = [
    "Brake Pad", "Engine Oil", "Air Filter", "Spark Plug",
    "Piston and Piston Rings", "Cylinder Block and Cylinder Head",
    "Crankshaft and Connecting Rod", "Camshaft and Timing Chain / Tensioner",
    "Engine Valves (Intake and Exhaust) & Valve Guides", "Engine Oil Filter",
    "Gasket Set (Head Gasket, Crankcase Gasket)", "Clutch Plates (Friction Plates & Steel Plates)",
    "Clutch Clutch Bell / Clutch Hub", "Drive Belt / Variator Rollers (for Scooters / Automatic CVT)",
    "Drive Chain and Sprocket Kit (Front & Rear Sprockets)", "Gear Shift Lever & Shift Shaft",
    "Carburetor / Fuel Injector", "Fuel Pump and Fuel Filter",
    "Fuel Tank Cap & Fuel Petcock (Fuel Cock Valve)", "Air Filter Element",
    "Throttle Body & Sensors (TPS, MAP sensor)", "Intake Manifold / Carburetor Holder Rubber",
    "Front Brake Disc Rotor & Rear Disc Rotor", "Disc Brake Pads (Front & Rear)",
    "Drum Brake Shoes & Springs", "Brake Caliper Assembly & Caliper Repair Kit",
    "Brake Master Cylinder (Front & Rear)", "Brake Levers & Brake Pedal", "Brake Fluid Hose Pipes",
    "ABS Wheel Speed Sensor", "12V Motorcycle/Scooter Battery", "Starter Motor / Self Motor",
    "Alternator / Stator Coil", "Starter Relay & Solenoid", "Regulator/Rectifier (RR Unit)",
    "CDI (Capacitor Discharge Ignition) / ECU (Engine Control Unit)", "Ignition Coil & Spark Plug Cap",
    "Headlight Assembly (Halogen / LED)", "Tail Light / Brake Light Assembly", "Turn Signal Indicator Lights",
    "Horn", "Handlebar Switch Assemblies (Starter Switch, Dimmer Switch, Horn Switch)",
    "Speedometer / Digital Instrument Cluster", "Front Telescopic Fork Assembly",
    "Front Fork Oil Seals & Dust Caps", "Front Fork Inner Tubes (Pipes)",
    "Rear Shock Absorbers (Mono-shock & Twin-shocks)", "Steering Cone Set / Headstock Ball Bearings",
    "Swingarm Bushing & Bearings", "Handlebar & Handlebar Risers",
    "Tubeless Tyres & Tube-type Tyres (Front & Rear)", "Inner Tubes", "Alloy Wheels & Spoke Rims",
    "Wheel Bearings & Dust Seals", "Tyre Valves", "Clutch Cable", "Throttle / Accelerator Cable",
    "Front Brake Cable & Rear Brake Cable (for Drum Brakes/Scooters)", "Speedometer Cable", "Choke Cable",
    "Exhaust Pipe / Silencer / Muffler", "Exhaust Gasket / O-Ring",
    "Main Stand & Side Stand (with Return Springs)", "Footrests & Footpeg Rubbers (Rider and Pillion)",
    "Rear View Mirrors (Left and Right)", "Chassis Frame Mounts & Crash Guards", "Front Mudguard / Fender",
    "Rear Mudguard / Number Plate Holder", "Visor / Windshield", "Side Panels & Cowls",
    "Fuel Tank Cover / Tank Fairing",
    "Full Scooter Body Fiber/Plastic Panels (Apron, Floorboard, Underseat)", "Seat Assembly & Seat Cover",
    "4T Engine Oil & 2T Oil", "Front Fork Oil", "Brake Fluid (DOT 3 / DOT 4)", "Radiator Coolant",
    "Chain Lube and Cleaner Spray", "Fastener Kit (Bolts, Nuts, Washers, Fairing Screws, Clips)"
];

const bikeSpareParts = bikeSparePartNames.map((partName, index) => ({
    partName,
    description: `Two-wheeler replacement part for ${partName.toLowerCase()}`,
    price: [850, 600, 450, 250][index] || 300 + ((index * 175) % 4200),
    quantity: 10 + (index % 21)
}));

async function ensureBikeSpareParts() {
    const existingParts = await SparePart.find({
        partName: { $in: bikeSparePartNames }
    }).select("partName");
    const existingNames = new Set(existingParts.map((part) => part.partName));
    const missingParts = bikeSpareParts.filter((part) => !existingNames.has(part.partName));

    if (missingParts.length > 0) {
        await SparePart.insertMany(missingParts);
    }

    const allParts = await SparePart.find();
    const uniqueParts = new Map(allParts.map((part) => [part.partName, part]));

    return [...uniqueParts.values()];
}

app.use(cors());
app.use(express.json({ limit: "8mb" }));


// ==================== MongoDB Connection ====================

mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log("MongoDB connected successfully");
    })
    .catch((error) => {
        console.log("MongoDB connection failed");
        console.log(error);
    });


// ==================== Home ====================

app.get("/", (req, res) => {
    res.send("Welcome to DynaMech!");
});


// ==================== About ====================

app.get("/about", (req, res) => {
    res.send("DynaMech is a vehicle repair service platform.");
});


// ==================== Register User ====================

app.post("/api/register", async (req, res) => {
    try {

        const {
            name,
            email,
            password,
            phone
        } = req.body;

        if (
            typeof name !== "string" || !name.trim() ||
            typeof email !== "string" || !email.trim() ||
            typeof password !== "string" || password.length < 8
        ) {
            return res.status(400).json({ message: "Name, email, and a password of at least 8 characters are required" });
        }

        // Check if email already exists

        const existingUser = await findAccountByEmail(email.trim().toLowerCase());

        if (existingUser) {
            return res.status(400).send(
                "Email already registered"
            );
        }


        // Hash password

        const hashedPassword = await bcrypt.hash(
            password,
            10
        );


        // Create new user

        const newUser = new User({
            name: name,

            email: email.trim().toLowerCase(),

            password: hashedPassword,
            phone: typeof phone === "string" ? phone.trim() : ""
        });


        // Save user

        await newUser.save();


        res.json({
            message: "User registered successfully",
            token: createAuthToken(newUser),
            user: {
                name: newUser.name,
                email: newUser.email,
                role: newUser.role,
                phone: newUser.phone
            }
        });

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Registration failed"
        );
    }
});


// ==================== Login User ====================

app.post("/api/login", async (req, res) => {
    try {

        const {
            email,
            password
        } = req.body;


        // Find user

        const user = await User.findOne({
            email: typeof email === "string" ? email.trim().toLowerCase() : ""
        });


        // Check user

        if (!user) {
            return res.status(401).send("Invalid email or password");
        }


        // Check password

        const passwordMatch = await bcrypt.compare(
            password,
            user.password
        );


        if (!passwordMatch) {
            return res.status(401).send("Invalid email or password");
        }

        if (!user.active) {
            return res.status(403).json({ message: "This account has been deactivated. Contact support." });
        }

        res.json({
            message: "Login successful",
            token: createAuthToken(user),
            user: {
                name: user.name,
                email: user.email,
                role: user.role,
                phone: user.phone
            }
        });

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Login failed"
        );
    }
});

app.post("/api/auth/forgot-password", async (req, res) => {
    try {
        const { email, role } = req.body;
        const Account = getAccountModel(role);
        const mailer = createMailer();
        if (!mailer) {
            return res.status(503).json({ message: "Password recovery is not configured. Contact the platform administrator." });
        }
        if (typeof email !== "string" || !Account) {
            return res.status(400).json({ message: "A valid email and account type are required" });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const account = await Account.findOne({ email: normalizedEmail });
        if (account) {
            const rawToken = crypto.randomBytes(32).toString("hex");
            account.passwordResetToken = crypto.createHash("sha256").update(rawToken).digest("hex");
            account.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000);
            await account.save();

            const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
            const resetUrl = `${frontendUrl}/reset-password?token=${rawToken}&email=${encodeURIComponent(normalizedEmail)}&role=${encodeURIComponent(role)}`;
            try {
                await mailer.sendMail({
                    from: process.env.SMTP_FROM || process.env.SMTP_USER,
                    to: normalizedEmail,
                    subject: "Reset your DynaMech password",
                    text: `Use this link within one hour to reset your password: ${resetUrl}`
                });
            } catch (error) {
                account.passwordResetToken = undefined;
                account.passwordResetExpires = undefined;
                await account.save();
                throw error;
            }
        }

        res.json({ message: "If an account matches these details, a password reset link has been sent." });
    } catch (error) {
        console.error("Password reset email failed", error);
        res.status(500).json({ message: "Could not send the password reset email" });
    }
});

app.post("/api/auth/reset-password", async (req, res) => {
    try {
        const { email, role, token, password } = req.body;
        const Account = getAccountModel(role);
        if (
            typeof email !== "string" || typeof token !== "string" ||
            typeof password !== "string" || password.length < 8 || !Account
        ) {
            return res.status(400).json({ message: "A valid reset link and a password of at least 8 characters are required" });
        }

        const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
        const account = await Account.findOne({
            email: email.trim().toLowerCase(),
            passwordResetToken: hashedToken,
            passwordResetExpires: { $gt: new Date() }
        });
        if (!account) {
            return res.status(400).json({ message: "This password reset link is invalid or expired" });
        }

        account.password = await bcrypt.hash(password, 10);
        account.passwordResetToken = undefined;
        account.passwordResetExpires = undefined;
        await account.save();
        res.json({ message: "Password updated. You can now sign in." });
    } catch (error) {
        console.error("Password reset failed", error);
        res.status(500).json({ message: "Could not reset the password" });
    }
});


// ==================== Request a Mechanic ====================

app.post("/api/service-request", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {

        const {
            vehicle,
            vehicleType,
            category,
            problem,
            urgency,
            location,
            problemImages
        } = req.body;

        if (!vehicle || !vehicleType || !problem || !location) {
            return res.status(400).send(
                "Vehicle, vehicle type, problem, and location are required"
            );
        }


        // Create service request

        const newRequest = new ServiceRequest({

            customerId: req.authUser.id,
            customerEmail: req.authUser.email,

            vehicleId: req.body.vehicleId || undefined,
            vehicle: vehicle,

            vehicleType: vehicleType,

            category: category,

            problem: problem,

            urgency: urgency,

            problemImages: Array.isArray(problemImages)
                ? problemImages.slice(0, 3)
                : [],

            location: location
        });
        newRequest.statusHistory.push({ status: "Pending", note: "Request submitted by customer" });


        // Save request

        await newRequest.save();


        const recommendedMechanics = await Mechanic.find({
            available: true,
            vehicleTypes: vehicleType
        }).select("name email vehicleTypes location rating completedJobs").limit(5);

        res.json({
            message: "Mechanic request submitted successfully",
            request: newRequest,
            recommendedMechanics: recommendedMechanics,
            guidance: "Simple repairs can be completed on-site. Complex repairs may require workshop support or towing."
        });

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Failed to submit mechanic request"
        );
    }
});


// ==================== My Requests ====================

app.get("/api/my-requests", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {

        const requests = await ServiceRequest.find({
            $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }]
        })
            .populate("assignedMechanic", "name phone rating currentLocation");


        // Send requests to React

        res.json(requests);

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Failed to get requests"
        );
    }
});

app.get("/api/me/profile", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const customer = await User.findById(req.authUser.id).select("-password -passwordResetToken -passwordResetExpires");
        if (!customer || !customer.active) return res.status(404).json({ message: "Customer account not found" });
        res.json(customer);
    } catch (error) {
        console.error("Customer profile lookup failed", error);
        res.status(500).json({ message: "Could not load customer profile" });
    }
});

app.patch("/api/me/profile", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const updates = {};
        for (const field of ["name", "phone"]) {
            if (typeof req.body[field] === "string" && req.body[field].trim()) {
                updates[field] = req.body[field].trim();
            }
        }
        let emailChanged = false;
        if (typeof req.body.email === "string") {
            const email = req.body.email.trim().toLowerCase();
            if (!email) return res.status(400).json({ message: "Email cannot be empty" });
            const existing = await User.findOne({ email, _id: { $ne: req.authUser.id } });
            if (existing || await Mechanic.exists({ email }) || await DeliveryBoy.exists({ email }) || await Admin.exists({ email })) {
                return res.status(409).json({ message: "That email is already in use" });
            }
            updates.email = email;
            emailChanged = email !== req.authUser.email;
        }

        if (emailChanged) {
            await Promise.all([
                ServiceRequest.updateMany(
                    { customerId: { $in: [null] }, customerEmail: req.authUser.email },
                    { $set: { customerId: req.authUser.id } }
                ),
                Order.updateMany(
                    { customerId: { $in: [null] }, customerEmail: req.authUser.email },
                    { $set: { customerId: req.authUser.id } }
                )
            ]);
        }

        const customer = await User.findByIdAndUpdate(req.authUser.id, { $set: updates }, { new: true })
            .select("-password -passwordResetToken -passwordResetExpires");
        if (!customer) return res.status(404).json({ message: "Customer account not found" });
        res.json({
            customer,
            token: emailChanged ? createAuthToken(customer) : undefined
        });
    } catch (error) {
        console.error("Customer profile update failed", error);
        res.status(500).json({ message: "Could not update customer profile" });
    }
});

app.post("/api/me/change-password", authenticateToken, requireRole("customer", "mechanic", "deliveryBoy", "admin"), requireActiveCustomerWhenApplicable, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 8) {
            return res.status(400).json({ message: "Current password and a new password of at least 8 characters are required" });
        }
        const Account = getAccountModel(req.authUser.role);
        const account = await Account.findById(req.authUser.id);
        if (!account || !(await bcrypt.compare(currentPassword, account.password))) {
            return res.status(400).json({ message: "Current password is incorrect" });
        }
        account.password = await bcrypt.hash(newPassword, 10);
        await account.save();
        res.json({ message: "Password changed successfully" });
    } catch (error) {
        console.error("Password update failed", error);
        res.status(500).json({ message: "Could not change password" });
    }
});

app.get("/api/me/vehicles", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const customer = await User.findById(req.authUser.id).select("vehicles");
        if (!customer) return res.status(404).json({ message: "Customer account not found" });
        res.json(customer.vehicles);
    } catch (error) {
        console.error("Vehicle lookup failed", error);
        res.status(500).json({ message: "Could not load vehicles" });
    }
});

app.post("/api/me/vehicles", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { name, model, registrationNumber, vehicleType } = req.body;
        if (
            typeof name !== "string" || !name.trim() ||
            typeof model !== "string" || !model.trim() ||
            typeof registrationNumber !== "string" || !registrationNumber.trim() ||
            !["Bike", "Car"].includes(vehicleType)
        ) {
            return res.status(400).json({ message: "Vehicle name, model, registration number, and type are required" });
        }
        const customer = await User.findById(req.authUser.id);
        if (!customer) return res.status(404).json({ message: "Customer account not found" });
        customer.vehicles.push({ name: name.trim(), model: model.trim(), registrationNumber: registrationNumber.trim().toUpperCase(), vehicleType });
        await customer.save();
        res.status(201).json(customer.vehicles[customer.vehicles.length - 1]);
    } catch (error) {
        console.error("Vehicle creation failed", error);
        res.status(500).json({ message: "Could not add vehicle" });
    }
});

app.patch("/api/me/vehicles/:vehicleId", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const customer = await User.findById(req.authUser.id);
        const vehicle = customer?.vehicles.id(req.params.vehicleId);
        if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });
        for (const field of ["name", "model", "registrationNumber"]) {
            if (typeof req.body[field] === "string" && req.body[field].trim()) {
                vehicle[field] = req.body[field].trim();
            }
        }
        if (req.body.vehicleType !== undefined) {
            if (!["Bike", "Car"].includes(req.body.vehicleType)) {
                return res.status(400).json({ message: "Vehicle type must be Bike or Car" });
            }
            vehicle.vehicleType = req.body.vehicleType;
        }
        await customer.save();
        res.json(vehicle);
    } catch (error) {
        console.error("Vehicle update failed", error);
        res.status(500).json({ message: "Could not update vehicle" });
    }
});

app.delete("/api/me/vehicles/:vehicleId", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const customer = await User.findById(req.authUser.id);
        if (!customer?.vehicles.id(req.params.vehicleId)) return res.status(404).json({ message: "Vehicle not found" });
        customer.vehicles.id(req.params.vehicleId).deleteOne();
        await customer.save();
        res.json({ message: "Vehicle removed" });
    } catch (error) {
        console.error("Vehicle deletion failed", error);
        res.status(500).json({ message: "Could not delete vehicle" });
    }
});

app.get("/api/me/dashboard", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const email = req.authUser.email;
        const [customer, repairRequests, orders, pending, ongoing, completed] = await Promise.all([
            User.findById(req.authUser.id).select("name email phone vehicles"),
            ServiceRequest.find({ $or: [{ customerId: req.authUser.id }, { customerEmail: email }] }).sort({ _id: -1 }).populate("assignedMechanic", "name phone rating currentLocation"),
            Order.find({ $or: [{ customerId: req.authUser.id }, { customerEmail: email }] }).sort({ _id: -1 }).populate("assignedDeliveryBoy", "name phone rating currentLocation"),
            ServiceRequest.countDocuments({ $or: [{ customerId: req.authUser.id }, { customerEmail: email }], status: { $in: ["Pending", "Assigned"] } }),
            ServiceRequest.countDocuments({ $or: [{ customerId: req.authUser.id }, { customerEmail: email }], status: { $in: ["Accepted", "Mechanic on the way", "Mechanic arrived", "Repair in progress"] } }),
            ServiceRequest.countDocuments({ $or: [{ customerId: req.authUser.id }, { customerEmail: email }], status: "Completed" })
        ]);
        if (!customer) return res.status(404).json({ message: "Customer account not found" });
        res.json({
            customer,
            metrics: {
                totalRepairBookings: repairRequests.length,
                pendingRequests: pending,
                ongoingServices: ongoing,
                completedServices: completed,
                sparePartsOrders: orders.length
            },
            repairRequests,
            orders
        });
    } catch (error) {
        console.error("Customer dashboard failed", error);
        res.status(500).json({ message: "Could not load customer dashboard" });
    }
});


// ==================== Spare Parts ====================


// Add spare part

app.post("/api/spare-parts", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const {
            partName,
            description,
            price,
            quantity,
            imageUrl = ""
        } = req.body;

        if (
            typeof partName !== "string" || !partName.trim() ||
            typeof description !== "string" || !description.trim() ||
            !Number.isFinite(price) || price < 0 ||
            !Number.isInteger(quantity) || quantity < 0 ||
            typeof imageUrl !== "string" ||
            (imageUrl.trim() && !/^https?:\/\//i.test(imageUrl.trim()))
        ) {
            return res.status(400).json({ message: "Part name, description, valid image URL, non-negative price, and whole-number stock are required" });
        }
        const newPart = new SparePart({
            partName: partName.trim(),
            description: description.trim(),
            price,
            quantity,
            imageUrl: imageUrl.trim()
        });
        await newPart.save();
        res.status(201).json(newPart);
    } catch (error) {
        console.error("Spare part creation failed", error);
        res.status(500).json({ message: "Failed to add spare part" });
    }
});

app.patch("/api/spare-parts/:partId", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const updates = {};
        if (req.body.partName !== undefined) {
            if (typeof req.body.partName !== "string" || !req.body.partName.trim()) return res.status(400).json({ message: "Part name cannot be empty" });
            updates.partName = req.body.partName.trim();
        }
        if (req.body.description !== undefined) {
            if (typeof req.body.description !== "string" || !req.body.description.trim()) return res.status(400).json({ message: "Description cannot be empty" });
            updates.description = req.body.description.trim();
        }
        if (req.body.imageUrl !== undefined) {
            if (typeof req.body.imageUrl !== "string") return res.status(400).json({ message: "Image URL must be a string" });
            const imageUrl = req.body.imageUrl.trim();
            if (imageUrl && !/^https?:\/\//i.test(imageUrl)) return res.status(400).json({ message: "Product image must be an HTTP or HTTPS URL" });
            updates.imageUrl = imageUrl;
        }
        if (req.body.price !== undefined) {
            if (!Number.isFinite(req.body.price) || req.body.price < 0) return res.status(400).json({ message: "Price must be a non-negative number" });
            updates.price = req.body.price;
        }
        if (req.body.quantity !== undefined) {
            if (!Number.isInteger(req.body.quantity) || req.body.quantity < 0) return res.status(400).json({ message: "Stock must be a non-negative whole number" });
            updates.quantity = req.body.quantity;
        }
        const currentPart = await SparePart.findById(req.params.partId);
        if (!currentPart) return res.status(404).json({ message: "Spare part not found" });
        if (updates.partName && updates.partName !== currentPart.partName) {
            const legacyActiveOrder = await Order.exists({
                partName: currentPart.partName,
                sparePart: { $exists: false },
                status: { $nin: ["Delivered", "Cancelled"] }
            });
            if (legacyActiveOrder) return res.status(409).json({ message: "This part cannot be renamed while older orders are active" });
        }
        const part = await SparePart.findByIdAndUpdate(req.params.partId, { $set: updates }, { new: true, runValidators: true });
        res.json(part);
    } catch (error) {
        console.error("Spare part update failed", error);
        res.status(500).json({ message: "Could not update spare part" });
    }
});

app.delete("/api/spare-parts/:partId", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const part = await SparePart.findById(req.params.partId);
        if (!part) return res.status(404).json({ message: "Spare part not found" });
        const [activeOrder, pendingPayment] = await Promise.all([
            Order.exists({
                $or: [{ sparePart: part._id }, { sparePart: { $exists: false }, partName: part.partName }],
                status: { $nin: ["Delivered", "Cancelled"] }
            }),
            Payment.exists({
                status: "Pending",
                lineItems: { $elemMatch: { partName: part.partName } }
            })
        ]);
        if (activeOrder || pendingPayment) {
            return res.status(409).json({ message: "This part cannot be deleted while active orders or payments exist" });
        }
        await part.deleteOne();
        res.json({ message: "Spare part removed" });
    } catch (error) {
        console.error("Spare part deletion failed", error);
        res.status(500).json({ message: "Could not delete spare part" });
    }
});


// ==================== Orders ====================


// Create a new order

app.post("/api/orders/checkout", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { items, deliveryAddress, paymentMethod = "COD" } = req.body;
        if (!validCartItems(items)) {
            return res.status(400).json({ message: "Cart is empty" });
        }
        if (typeof deliveryAddress !== "string" || deliveryAddress.trim().length < 8) {
            return res.status(400).json({ message: "Enter a complete delivery address" });
        }
        if (paymentMethod !== "COD") {
            return res.status(400).json({ message: "Choose Cash on Delivery or create a Razorpay payment first" });
        }

        const customer = await User.findById(req.authUser.id);
        if (!customer || !customer.active) return res.status(404).json({ message: "Customer account not found" });
        const lines = items.map((item) => ({ partName: item.partName.trim(), quantity: item.quantity }));
        const payment = await Payment.create({
            customer: customer._id,
            amount: 0,
            method: "COD",
            status: "Pending",
            lineItems: lines.map((item) => ({ partName: item.partName, quantity: item.quantity, price: 0 })),
            deliveryAddress: deliveryAddress.trim()
        });
        let createdOrders = [];
        try {
            createdOrders = await createCheckoutOrders(customer, lines, deliveryAddress.trim(), "COD", "Pending");
            payment.orders = createdOrders.map((order) => order._id);
            payment.amount = createdOrders.reduce((sum, order) => sum + order.totalPrice, 0);
            payment.lineItems = createdOrders.map((order) => ({ partName: order.partName, quantity: order.quantity, price: order.price }));
            await payment.save();
        } catch (error) {
            await restoreCheckoutOrders(createdOrders);
            await Payment.deleteOne({ _id: payment._id });
            throw error;
        }
        res.status(201).json({
            message: "Cart checkout completed successfully",
            orders: createdOrders,
            payment
        });
    } catch (error) {
        console.error("Cart checkout failed", error);
        if (error.status) {
            return res.status(error.status).json({ message: error.message });
        }
        res.status(500).json({ message: "Failed to complete cart checkout" });
    }
});

app.post("/api/payments/razorpay/order", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env;
        const { items, deliveryAddress } = req.body;
        if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
            return res.status(503).json({ message: "Online payments are not configured. Choose Cash on Delivery or contact support." });
        }
        if (!validCartItems(items) || typeof deliveryAddress !== "string" || deliveryAddress.trim().length < 8) {
            return res.status(400).json({ message: "Valid cart items and a complete delivery address are required" });
        }

        const customer = await User.findById(req.authUser.id);
        if (!customer || !customer.active) return res.status(404).json({ message: "Customer account not found" });
        const lineItems = [];
        for (const item of items) {
            const part = await SparePart.findOne({ partName: item.partName.trim() });
            if (!part || part.quantity < item.quantity) {
                return res.status(400).json({ message: `Insufficient stock for ${item.partName}` });
            }
            lineItems.push({ partName: part.partName, quantity: item.quantity, price: part.price });
        }
        const amount = lineItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const providerResponse = await fetch("https://api.razorpay.com/v1/orders", {
            method: "POST",
            headers: {
                Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ amount: Math.round(amount * 100), currency: "INR", receipt: `dm-${Date.now()}` })
        });
        const providerOrder = await providerResponse.json();
        if (!providerResponse.ok) {
            console.error("Razorpay order creation failed", providerOrder);
            return res.status(502).json({ message: "Could not start online payment. Try again or choose Cash on Delivery." });
        }

        await Payment.create({
            customer: customer._id,
            amount,
            method: "Razorpay",
            status: "Pending",
            providerOrderId: providerOrder.id,
            lineItems,
            deliveryAddress: deliveryAddress.trim()
        });
        res.status(201).json({
            keyId: RAZORPAY_KEY_ID,
            orderId: providerOrder.id,
            amount: providerOrder.amount,
            currency: providerOrder.currency,
            customer: { name: customer.name, email: customer.email, phone: customer.phone }
        });
    } catch (error) {
        console.error("Razorpay payment initialization failed", error);
        res.status(500).json({ message: "Could not start online payment" });
    }
});

app.post("/api/payments/repair/razorpay/order", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env;
        const { repairRequestId } = req.body;
        if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
            return res.status(503).json({ message: "Online payments are not configured. Contact support to arrange payment." });
        }
        const repair = await ServiceRequest.findOne({
            _id: repairRequestId,
            $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }],
            paymentStatus: "Pending",
            estimatedCost: { $gt: 0 },
            status: { $nin: ["Cancelled", "Rejected"] }
        });
        if (!repair) return res.status(404).json({ message: "A payable repair quote was not found" });
        const existingPayment = await Payment.findOne({
            customer: req.authUser.id,
            repairRequest: repair._id,
            status: "Pending"
        });
        if (existingPayment) {
            if (existingPayment.method !== "Razorpay" || !existingPayment.providerOrderId) {
                return res.status(409).json({ message: "A cash payment is already pending for this repair" });
            }
            const customer = await User.findById(req.authUser.id).select("name email phone");
            return res.json({
                keyId: RAZORPAY_KEY_ID,
                orderId: existingPayment.providerOrderId,
                amount: Math.round(existingPayment.amount * 100),
                currency: existingPayment.currency,
                customer
            });
        }
        const providerResponse = await fetch("https://api.razorpay.com/v1/orders", {
            method: "POST",
            headers: {
                Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                amount: Math.round(repair.estimatedCost * 100),
                currency: "INR",
                receipt: `repair-${repair._id}-${Date.now()}`
            })
        });
        const providerOrder = await providerResponse.json();
        if (!providerResponse.ok) {
            console.error("Razorpay repair order creation failed", providerOrder);
            return res.status(502).json({ message: "Could not start online payment. Try again or contact support." });
        }
        await Payment.create({
            customer: req.authUser.id,
            repairRequest: repair._id,
            amount: repair.estimatedCost,
            method: "Razorpay",
            status: "Pending",
            providerOrderId: providerOrder.id
        });
        repair.paymentMethod = "Razorpay";
        repair.paymentReference = providerOrder.id;
        await repair.save();
        const customer = await User.findById(req.authUser.id).select("name email phone");
        res.status(201).json({
            keyId: RAZORPAY_KEY_ID,
            orderId: providerOrder.id,
            amount: providerOrder.amount,
            currency: providerOrder.currency,
            customer
        });
    } catch (error) {
        console.error("Repair payment initialization failed", error);
        res.status(500).json({ message: "Could not start repair payment" });
    }
});

app.post("/api/payments/repair/cod", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { repairRequestId } = req.body;
        const repair = await ServiceRequest.findOne({
            _id: repairRequestId,
            $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }],
            paymentStatus: "Pending",
            estimatedCost: { $gt: 0 },
            status: { $nin: ["Cancelled", "Rejected"] }
        });
        if (!repair) return res.status(404).json({ message: "A payable repair quote was not found" });
        const existingPayment = await Payment.findOne({
            customer: req.authUser.id,
            repairRequest: repair._id,
            status: "Pending"
        });
        if (existingPayment) return res.status(409).json({ message: "A payment is already pending for this repair" });
        const payment = await Payment.create({
            customer: req.authUser.id,
            repairRequest: repair._id,
            amount: repair.estimatedCost,
            method: "COD",
            status: "Pending"
        });
        repair.paymentMethod = "COD";
        repair.paymentReference = payment._id.toString();
        await repair.save();
        res.status(201).json(payment);
    } catch (error) {
        console.error("Repair COD payment initialization failed", error);
        res.status(500).json({ message: "Could not record repair payment" });
    }
});

app.post("/api/payments/razorpay/verify", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { RAZORPAY_KEY_SECRET } = process.env;
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
        if (!RAZORPAY_KEY_SECRET) return res.status(503).json({ message: "Online payment verification is not configured" });
        if (![razorpay_order_id, razorpay_payment_id, razorpay_signature].every((value) => typeof value === "string" && value)) {
            return res.status(400).json({ message: "Payment verification details are incomplete" });
        }
        const payment = await Payment.findOne({
            customer: req.authUser.id,
            providerOrderId: razorpay_order_id
        });
        if (!payment) return res.status(404).json({ message: "Payment order not found" });
        const customer = await User.findById(req.authUser.id);
        if (!customer || !customer.active) return res.status(404).json({ message: "Customer account not found" });
        if (payment.status === "Paid") {
            if (payment.providerPaymentId !== razorpay_payment_id) return res.status(409).json({ message: "Payment was already verified with a different reference" });
            if (payment.repairRequest) {
                await ServiceRequest.updateOne(
                    { _id: payment.repairRequest, paymentStatus: "Pending" },
                    { $set: { paymentStatus: "Paid" } }
                );
            }
            return res.json({ message: "Payment already verified", orders: await Order.find({ _id: { $in: payment.orders } }), payment });
        }

        const expected = crypto.createHmac("sha256", RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest();
        const provided = Buffer.from(razorpay_signature, "hex");
        if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
            return res.status(400).json({ message: "Payment signature verification failed" });
        }

        const now = new Date();
        const claim = await Payment.findOneAndUpdate(
            {
                _id: payment._id,
                status: "Pending",
                $or: [
                    { verificationClaimedAt: { $exists: false } },
                    { verificationClaimedAt: { $lt: new Date(now.getTime() - 2 * 60 * 1000) } }
                ]
            },
            { $set: { verificationClaimedAt: now } },
            { new: true }
        );
        if (!claim) {
            const latestPayment = await Payment.findById(payment._id);
            if (latestPayment?.status === "Paid" && latestPayment.providerPaymentId === razorpay_payment_id) {
                return res.json({
                    message: "Payment already verified",
                    orders: await Order.find({ _id: { $in: latestPayment.orders } }),
                    payment: latestPayment
                });
            }
            return res.status(409).json({ message: "Payment verification is already in progress or this payment is no longer pending" });
        }

        try {
            if (claim.repairRequest) {
                const repair = await ServiceRequest.findOne({
                    _id: claim.repairRequest,
                    $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }],
                    status: { $nin: ["Cancelled", "Rejected"] },
                    estimatedCost: claim.amount
                });
                if (!repair) {
                    await Payment.updateOne({ _id: claim._id, status: "Pending" }, { $unset: { verificationClaimedAt: "" } });
                    return res.status(409).json({ message: "The repair quote changed or is no longer payable. Contact support." });
                }
                claim.providerPaymentId = razorpay_payment_id;
                claim.status = "Paid";
                claim.verificationClaimedAt = undefined;
                await claim.save();
                repair.paymentStatus = "Paid";
                await repair.save();
                return res.json({ message: "Repair payment verified", orders: [], payment: claim });
            }
            const orders = await createCheckoutOrders(customer, claim.lineItems, claim.deliveryAddress, "Razorpay", "Paid", razorpay_payment_id);
            try {
                claim.orders = orders.map((order) => order._id);
                claim.providerPaymentId = razorpay_payment_id;
                claim.status = "Paid";
                claim.verificationClaimedAt = undefined;
                await claim.save();
            } catch (error) {
                await restoreCheckoutOrders(orders);
                throw error;
            }
            return res.json({ message: "Payment verified and order placed", orders, payment: claim });
        } catch (error) {
            await Payment.updateOne(
                { _id: claim._id, status: "Pending" },
                { $unset: { verificationClaimedAt: "" } }
            );
            throw error;
        }
    } catch (error) {
        console.error("Razorpay payment verification failed", error);
        if (error.status) return res.status(error.status).json({ message: error.message });
        res.status(500).json({ message: "Could not verify payment" });
    }
});

app.post("/api/orders", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {

        // Get order details from React

        const { partName, quantity } = req.body;

        if (
            typeof partName !== "string" ||
            !partName.trim() ||
            !Number.isInteger(quantity) ||
            quantity < 1
        ) {
            return res.status(400).json({
                message: "A spare part and a positive whole-number quantity are required"
            });
        }


        // Find spare part

        const sparePart = await SparePart.findOne({ partName: partName.trim() });


        // Check spare part

        if (!sparePart) {
            return res.status(404).send(
                "Spare part not found"
            );
        }


        // Check stock

        const stockUpdate = await SparePart.updateOne(
            { _id: sparePart._id, quantity: { $gte: quantity } },
            { $inc: { quantity: -quantity } }
        );

        if (stockUpdate.modifiedCount !== 1) {
            return res.status(400).json({ message: "Not enough stock available" });
        }

        const newOrder = new Order({
            customerEmail: req.authUser.email,
            customerId: req.authUser.id,
            sparePart: sparePart._id,
            partName: sparePart.partName,
            price: sparePart.price,
            quantity: quantity,
            totalPrice: sparePart.price * quantity
        });

        try {
            await newOrder.save();
        } catch (error) {
            await SparePart.updateOne(
                { _id: sparePart._id },
                { $inc: { quantity: quantity } }
            );
            throw error;
        }

        res.status(201).json({
            message: "Order placed successfully",
            order: newOrder
        });

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Failed to place order"
        );
    }
});


// Get customer's orders

app.get("/api/orders", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {

        const orders = await Order.find({ $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }] })
            .populate("assignedDeliveryBoy", "name phone rating currentLocation");


        // Send orders to React

        res.json(orders);

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Failed to get orders"
        );
    }
});

app.post("/api/me/orders/:orderId/cancel", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const existingOrder = await Order.findOne({
            _id: req.params.orderId,
            $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }]
        });
        if (!existingOrder || existingOrder.status !== "Pending") {
            return res.status(404).json({ message: "Only pending orders can be cancelled" });
        }
        if (existingOrder.paymentStatus === "Paid") {
            return res.status(409).json({ message: "Paid orders cannot be cancelled online. Contact support to request a refund." });
        }
        const order = await Order.findOneAndUpdate(
            { _id: existingOrder._id, status: "Pending", paymentStatus: { $ne: "Paid" } },
            {
                $set: { status: "Cancelled" },
                $push: { statusHistory: { status: "Cancelled", note: "Cancelled by customer" } }
            },
            { new: true }
        );
        if (!order) return res.status(409).json({ message: "This order can no longer be cancelled" });

        await SparePart.updateOne(
            order.sparePart ? { _id: order.sparePart } : { partName: order.partName },
            { $inc: { quantity: order.quantity } }
        );
        const codPayment = await Payment.findOneAndUpdate({
            orders: order._id,
            method: "COD",
            status: "Pending"
        }, {
            $pull: {
                orders: order._id,
                lineItems: { partName: order.partName, quantity: order.quantity }
            },
            $inc: { amount: -order.totalPrice }
        }, { new: true });
        if (codPayment) {
            if (!codPayment.orders.length) {
                await Payment.updateOne({ _id: codPayment._id, status: "Pending" }, { $set: { status: "Cancelled", amount: 0 } });
            }
        }
        res.json(order);
    } catch (error) {
        console.error("Order cancellation failed", error);
        res.status(500).json({ message: "Could not cancel order" });
    }
});

app.post("/api/me/requests/:requestId/cancel", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const request = await ServiceRequest.findOne({
            _id: req.params.requestId,
            $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }],
            status: { $in: ["Pending", "Assigned"] }
        });
        if (!request) return res.status(404).json({ message: "Only pending, unstarted requests can be cancelled" });
        if (request.paymentStatus === "Paid") return res.status(409).json({ message: "A paid repair cannot be cancelled online. Contact support." });
        await Payment.updateMany(
            { repairRequest: request._id, status: "Pending" },
            { $set: { status: "Failed" } }
        );
        request.paymentStatus = "Not required";
        request.paymentReference = "";
        request.status = "Cancelled";
        request.statusHistory.push({ status: "Cancelled", note: "Cancelled by customer" });
        await request.save();
        res.json(request);
    } catch (error) {
        console.error("Repair request cancellation failed", error);
        res.status(500).json({ message: "Could not cancel repair request" });
    }
});

app.get("/api/me/payments", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        res.json(await Payment.find({ customer: req.authUser.id }).sort({ _id: -1 }).populate("repairRequest", "vehicle problem"));
    } catch (error) {
        console.error("Payment history lookup failed", error);
        res.status(500).json({ message: "Could not load payment history" });
    }
});

app.get("/api/me/reviews", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        res.json(await Rating.find({ customer: req.authUser.id }).sort({ _id: -1 }));
    } catch (error) {
        console.error("Review history lookup failed", error);
        res.status(500).json({ message: "Could not load reviews" });
    }
});

app.post("/api/me/reviews", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { repairRequestId, orderId, rating, review = "" } = req.body;
        if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof review !== "string") {
            return res.status(400).json({ message: "Choose a rating from 1 to 5 and provide valid feedback" });
        }

        let workerType;
        let workerId;
        let jobQuery;
        if (repairRequestId && !orderId) {
            const request = await ServiceRequest.findOne({
                _id: repairRequestId,
                $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }],
                status: "Completed"
            });
            if (!request?.assignedMechanic) return res.status(400).json({ message: "Only completed repairs with an assigned mechanic can be reviewed" });
            workerType = "mechanic";
            workerId = request.assignedMechanic;
            jobQuery = { repairRequest: request._id };
        } else if (orderId && !repairRequestId) {
            const order = await Order.findOne({
                _id: orderId,
                $or: [{ customerId: req.authUser.id }, { customerEmail: req.authUser.email }],
                status: "Delivered"
            });
            if (!order?.assignedDeliveryBoy) return res.status(400).json({ message: "Only delivered orders with an assigned delivery boy can be reviewed" });
            workerType = "deliveryBoy";
            workerId = order.assignedDeliveryBoy;
            jobQuery = { order: order._id };
        } else {
            return res.status(400).json({ message: "Provide either a repair request or order to review" });
        }

        const savedRating = await Rating.findOneAndUpdate(
            { customer: req.authUser.id, ...jobQuery },
            { customer: req.authUser.id, workerType, worker: workerId, rating, review: review.trim(), ...jobQuery },
            { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
        );
        const average = await Rating.aggregate([
            { $match: { worker: new mongoose.Types.ObjectId(workerId), workerType } },
            { $group: { _id: null, average: { $avg: "$rating" } } }
        ]);
        const Model = workerModel(workerType);
        await Model.updateOne({ _id: workerId }, { $set: { rating: average[0]?.average || 0 } });
        res.status(201).json(savedRating);
    } catch (error) {
        console.error("Review submission failed", error);
        res.status(500).json({ message: "Could not submit review" });
    }
});

app.get("/api/me/complaints", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        res.json(await Complaint.find({ customer: req.authUser.id }).sort({ _id: -1 }));
    } catch (error) {
        console.error("Complaint history lookup failed", error);
        res.status(500).json({ message: "Could not load complaints" });
    }
});

app.post("/api/me/complaints", authenticateToken, requireCustomer, requireActiveCustomer, async (req, res) => {
    try {
        const { subject, description, aboutRole, repairRequest, order } = req.body;
        if (
            typeof subject !== "string" || !subject.trim() ||
            typeof description !== "string" || !description.trim() ||
            !["mechanic", "deliveryBoy", "order", "platform"].includes(aboutRole)
        ) {
            return res.status(400).json({ message: "A subject, description, and complaint type are required" });
        }
        const complaint = await Complaint.create({
            customer: req.authUser.id,
            customerEmail: req.authUser.email,
            subject: subject.trim(),
            description: description.trim(),
            aboutRole,
            repairRequest: repairRequest || undefined,
            order: order || undefined
        });
        res.status(201).json(complaint);
    } catch (error) {
        console.error("Complaint submission failed", error);
        res.status(500).json({ message: "Could not submit complaint" });
    }
});


// ==================== Add Sample Spare Parts ====================

app.post("/api/add-sample-parts", authenticateToken, requireAdmin, async (req, res) => {
    try {
        await ensureBikeSpareParts();


        res.send(
            "Sample spare parts added successfully"
        );

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Failed to add sample parts"
        );
    }
});


// ==================== Get Spare Parts ====================

app.get("/api/spare-parts", async (req, res) => {
    try {
        const parts = await ensureBikeSpareParts();


        // Send parts to React

        res.json(parts);

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Failed to get spare parts"
        );
    }
});


// ==================== Admin ====================


// ==================== Admin Login ====================

app.post("/api/workers/register", (req, res) => {
    workerUpload(req, res, async (uploadError) => {
        if (uploadError) {
            removeUploadedFiles(req.files);
            return res.status(400).json({ message: uploadError.message });
        }

        const files = req.files || {};
        try {
            const {
                role, name, email, password, phone, address,
                vehicleTypes, skills, experienceYears, vehicleDetails
            } = req.body;
            const Model = workerModel(role);
            if (!Model) {
                removeUploadedFiles(files);
                return res.status(400).json({ message: "Choose Mechanic or Delivery Boy as your role" });
            }
            if (
                typeof name !== "string" || !name.trim() ||
                typeof email !== "string" || !email.trim() ||
                typeof password !== "string" || password.length < 8 ||
                typeof phone !== "string" || !phone.trim() ||
                typeof address !== "string" || !address.trim()
            ) {
                removeUploadedFiles(files);
                return res.status(400).json({ message: "Name, email, password, phone, and address are required" });
            }
            if (!getUploadedFilename(files, "profilePhoto") || !getUploadedFilename(files, "identityDocument")) {
                removeUploadedFiles(files);
                return res.status(400).json({ message: "A profile photo and identity document are required" });
            }
            if (role === "deliveryBoy" && (
                !getUploadedFilename(files, "drivingLicence") ||
                !getUploadedFilename(files, "vehicleDocument") ||
                typeof vehicleDetails !== "string" || !vehicleDetails.trim()
            )) {
                removeUploadedFiles(files);
                return res.status(400).json({ message: "Delivery boys must provide vehicle details, a driving licence, and vehicle documents" });
            }

            const normalizedEmail = email.trim().toLowerCase();
            if (await findAccountByEmail(normalizedEmail)) {
                removeUploadedFiles(files);
                return res.status(409).json({ message: "An account already uses this email" });
            }

            const splitList = (value) => {
                if (typeof value !== "string") return [];
                try {
                    const parsed = JSON.parse(value);
                    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
                } catch {
                    return value.split(",").map((item) => item.trim()).filter(Boolean);
                }
            };
            const common = {
                name: name.trim(),
                email: normalizedEmail,
                password: await bcrypt.hash(password, 10),
                phone: phone.trim(),
                address: address.trim(),
                profilePhoto: getUploadedFilename(files, "profilePhoto"),
                identityDocument: getUploadedFilename(files, "identityDocument"),
                approvalStatus: "Pending",
                available: false
            };

            const parsedVehicleTypes = splitList(vehicleTypes).filter((type) => ["Bike", "Car"].includes(type));
            if (role === "mechanic" && parsedVehicleTypes.length === 0) {
                removeUploadedFiles(files);
                return res.status(400).json({ message: "Mechanics must select at least one vehicle type" });
            }
            const worker = role === "mechanic"
                ? await Model.create({
                    ...common,
                    vehicleTypes: parsedVehicleTypes,
                    skills: splitList(skills),
                    experienceYears: Math.max(0, Number(experienceYears) || 0),
                    certificates: (files.certificates || []).map((file) => file.filename)
                })
                : await Model.create({
                    ...common,
                    vehicleDetails: vehicleDetails.trim(),
                    drivingLicence: getUploadedFilename(files, "drivingLicence"),
                    vehicleDocument: getUploadedFilename(files, "vehicleDocument")
                });

            res.status(201).json({
                message: "Registration submitted. Sign in to check approval status.",
                token: createAuthToken({ _id: worker._id, email: worker.email, role }),
                user: {
                    id: worker._id,
                    name: worker.name,
                    email: worker.email,
                    role,
                    approvalStatus: worker.approvalStatus
                }
            });
        } catch (error) {
            removeUploadedFiles(files);
            if (error.code === 11000) {
                return res.status(409).json({ message: "An account already uses this email" });
            }
            console.error("Worker registration failed", error);
            return res.status(500).json({ message: "Worker registration failed" });
        }
    });
});

app.post("/api/workers/login", async (req, res) => {
    try {
        const { email, password, role } = req.body;
        const Model = workerModel(role);
        if (typeof email !== "string" || typeof password !== "string" || !Model) {
            return res.status(400).json({ message: "Choose a worker role and enter a valid email and password" });
        }

        const worker = await Model.findOne({ email: email.trim().toLowerCase() });
        if (!worker || !(await bcrypt.compare(password, worker.password))) {
            return res.status(401).json({ message: "Invalid email or password" });
        }
        const approvalStatus = worker.verified ? "Approved" : worker.approvalStatus || "Pending";

        res.json({
            message: "Login successful",
            token: createAuthToken({ _id: worker._id, email: worker.email, role }),
            user: {
                id: worker._id,
                name: worker.name,
                email: worker.email,
                role,
                approvalStatus,
                available: worker.available
            }
        });
    } catch (error) {
        console.error("Worker login failed", error);
        res.status(500).json({ message: "Worker login failed" });
    }
});

app.get("/api/workers/me", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        const Model = workerModel(req.authUser.role);
        const worker = await Model.findById(req.authUser.id).select("-password -passwordResetToken -passwordResetExpires");
        if (!worker) return res.status(404).json({ message: "Worker account not found" });
        res.json(worker);
    } catch (error) {
        console.error("Worker profile lookup failed", error);
        res.status(500).json({ message: "Could not load worker profile" });
    }
});

app.get("/api/workers/reviews", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        res.json(await Rating.find({
            worker: req.authUser.id,
            workerType: req.authUser.role
        }).sort({ _id: -1 }).populate("customer", "name").limit(100));
    } catch (error) {
        console.error("Worker review lookup failed", error);
        res.status(500).json({ message: "Could not load worker reviews" });
    }
});

app.patch("/api/workers/me", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        const Model = workerModel(req.authUser.role);
        const updates = {};
        for (const field of ["name", "phone", "address"]) {
            if (typeof req.body[field] === "string" && req.body[field].trim()) {
                updates[field] = req.body[field].trim();
            }
        }
        const worker = await Model.findByIdAndUpdate(req.authUser.id, { $set: updates }, { new: true })
            .select("-password -passwordResetToken -passwordResetExpires");
        if (!worker) return res.status(404).json({ message: "Worker account not found" });
        res.json(worker);
    } catch (error) {
        console.error("Worker profile update failed", error);
        res.status(500).json({ message: "Could not update worker profile" });
    }
});

app.patch("/api/workers/availability", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        if (typeof req.body.available !== "boolean") {
            return res.status(400).json({ message: "Availability must be true or false" });
        }
        const Model = workerModel(req.authUser.role);
        const worker = await Model.findById(req.authUser.id);
        if (!worker) return res.status(404).json({ message: "Worker account not found" });
        const approved = worker.approvalStatus === "Approved" || worker.verified === true;
        if (!approved) return res.status(403).json({ message: "Only approved workers can change availability" });
        worker.available = req.body.available;
        await worker.save();
        res.json({ available: worker.available });
    } catch (error) {
        console.error("Worker availability update failed", error);
        res.status(500).json({ message: "Could not update availability" });
    }
});

app.patch("/api/workers/location", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        const { latitude, longitude } = req.body;
        if (
            !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180
        ) {
            return res.status(400).json({ message: "Valid latitude and longitude are required" });
        }

        const Model = workerModel(req.authUser.role);
        const worker = await Model.findById(req.authUser.id);
        if (!worker) return res.status(404).json({ message: "Worker account not found" });
        if (!(worker.approvalStatus === "Approved" || worker.verified === true) || !worker.available) {
            return res.status(403).json({ message: "Location sharing is available only while an approved worker is online" });
        }
        worker.currentLocation = { latitude, longitude, updatedAt: new Date() };
        await worker.save();
        res.json({ message: "Location updated" });
    } catch (error) {
        console.error("Worker location update failed", error);
        res.status(500).json({ message: "Could not update worker location" });
    }
});

app.get("/api/workers/jobs", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        const Model = workerModel(req.authUser.role);
        const worker = await Model.findById(req.authUser.id);
        if (!worker) return res.status(404).json({ message: "Worker account not found" });
        if (!(worker.approvalStatus === "Approved" || worker.verified === true)) {
            return res.json({ approvalStatus: worker.approvalStatus || "Pending", available: false, jobs: [] });
        }

        if (req.authUser.role === "mechanic") {
            const supportedTypes = (worker.vehicleTypes || []).map((type) => type.toLowerCase());
            const requests = await ServiceRequest.find({
                $or: [
                    { assignedMechanic: req.authUser.id },
                    { status: "Pending", assignedMechanic: { $exists: false } }
                ]
            }).sort({ _id: -1 }).limit(100).populate("customerId", "name phone");
            const jobs = requests.filter((request) =>
                request.assignedMechanic?.toString() === req.authUser.id ||
                supportedTypes.includes(String(request.vehicleType).toLowerCase())
            );
            return res.json({ approvalStatus: worker.verified ? "Approved" : worker.approvalStatus || "Pending", available: worker.available, jobs });
        }

        const jobs = await Order.find({ assignedDeliveryBoy: req.authUser.id })
            .sort({ _id: -1 }).limit(100).populate("customerId", "name phone");
        return res.json({ approvalStatus: worker.approvalStatus, available: worker.available, jobs });
    } catch (error) {
        console.error("Worker jobs lookup failed", error);
        res.status(500).json({ message: "Could not load worker requests" });
    }
});

app.patch("/api/workers/jobs/:kind/:jobId", authenticateToken, requireRole("mechanic", "deliveryBoy"), async (req, res) => {
    try {
        const { kind } = req.params;
        const { status, note = "" } = req.body;
        const worker = await workerModel(req.authUser.role).findById(req.authUser.id);
        if (!worker) return res.status(404).json({ message: "Worker account not found" });
        if (!(worker.approvalStatus === "Approved" || worker.verified === true)) {
            return res.status(403).json({ message: "Your registration must be approved before receiving work" });
        }

        if (req.authUser.role === "mechanic" && kind === "repair") {
            const request = await ServiceRequest.findById(req.params.jobId);
            if (!request) return res.status(404).json({ message: "Repair request not found" });
            if (request.assignedMechanic && request.assignedMechanic.toString() !== req.authUser.id) {
                return res.status(403).json({ message: "This repair is assigned to another mechanic" });
            }
            if (status === "Rejected") {
                if (!["Pending", "Assigned"].includes(request.status)) {
                    return res.status(400).json({ message: "Only a new repair request can be declined" });
                }
                if (request.assignedMechanic) request.assignedMechanic = undefined;
                request.status = "Pending";
                request.statusHistory.push({ status: "Pending", note: `Declined by ${worker.name}` });
            } else if (
                status === "Accepted" &&
                ((request.status === "Pending" && !request.assignedMechanic) ||
                    (request.status === "Assigned" && request.assignedMechanic?.toString() === req.authUser.id))
            ) {
                if (!worker.available) return res.status(403).json({ message: "Set your availability to online before accepting a request" });
                const assignmentFilter = request.status === "Pending"
                    ? { status: "Pending", assignedMechanic: { $in: [null] } }
                    : { status: "Assigned", assignedMechanic: worker._id };
                const acceptedRequest = await ServiceRequest.findOneAndUpdate(
                    { _id: request._id, ...assignmentFilter },
                    {
                        $set: { assignedMechanic: worker._id, status: "Accepted" },
                        $push: { statusHistory: { status, note: `Accepted by ${worker.name}` } }
                    },
                    { new: true }
                );
                if (!acceptedRequest) return res.status(409).json({ message: "This repair request was accepted or assigned by another worker" });
                return res.json(acceptedRequest);
            } else {
                const next = {
                    Accepted: ["Mechanic on the way"],
                    "Mechanic on the way": ["Mechanic arrived"],
                    "Mechanic arrived": ["Repair in progress"],
                    "Repair in progress": ["Completed"]
                };
                if (!next[request.status]?.includes(status) || request.assignedMechanic?.toString() !== req.authUser.id) {
                    return res.status(400).json({ message: "That repair status transition is not allowed" });
                }
                request.status = status;
                request.statusHistory.push({ status, note: typeof note === "string" ? note.trim() : "" });
                if (status === "Completed") {
                    worker.completedJobs = (worker.completedJobs || 0) + 1;
                    worker.currentLocation = {};
                    await worker.save();
                }
            }
            await request.save();
            return res.json(request);
        }

        if (req.authUser.role === "deliveryBoy" && kind === "delivery") {
            const order = await Order.findById(req.params.jobId);
            if (!order) return res.status(404).json({ message: "Delivery order not found" });
            if (!order.assignedDeliveryBoy || order.assignedDeliveryBoy.toString() !== req.authUser.id) {
                return res.status(403).json({ message: "This order is not assigned to you" });
            }
            const next = {
                "Delivery boy assigned": ["Accepted"],
                Accepted: ["Picked up"],
                "Picked up": ["Out for delivery"],
                "Out for delivery": ["Delivered"]
            };
            if (!next[order.status]?.includes(status)) {
                return res.status(400).json({ message: "That delivery status transition is not allowed" });
            }
            order.status = status;
            order.statusHistory.push({ status, note: typeof note === "string" ? note.trim() : "" });
            if (status === "Delivered") {
                worker.completedDeliveries = (worker.completedDeliveries || 0) + 1;
                worker.currentLocation = {};
                await worker.save();
            }
            await order.save();
            return res.json(order);
        }

        return res.status(400).json({ message: "This worker role cannot update that kind of request" });
    } catch (error) {
        console.error("Worker job update failed", error);
        res.status(500).json({ message: "Could not update request" });
    }
});

app.get("/api/workers/:role/:id/documents/:filename", authenticateToken, requireRole("mechanic", "deliveryBoy", "admin"), async (req, res) => {
    try {
        const { role, id } = req.params;
        const Model = workerModel(role);
        if (!Model) return res.status(404).json({ message: "Document not found" });
        if (req.authUser.role !== "admin" && (req.authUser.role !== role || req.authUser.id !== id)) {
            return res.status(403).json({ message: "You cannot access this document" });
        }

        const worker = await Model.findById(id).select("profilePhoto identityDocument certificates drivingLicence vehicleDocument");
        const filename = path.basename(req.params.filename);
        const workerFiles = worker ? [
            worker.profilePhoto,
            worker.identityDocument,
            ...(worker.certificates || []),
            worker.drivingLicence,
            worker.vehicleDocument
        ].filter(Boolean) : [];
        if (!workerFiles.includes(filename)) return res.status(404).json({ message: "Document not found" });

        const filepath = path.join(privateUploadDirectory, filename);
        if (!fs.existsSync(filepath)) return res.status(404).json({ message: "Document file is missing" });
        res.sendFile(filepath, { headers: { "Content-Disposition": `attachment; filename="${filename}"` } });
    } catch (error) {
        console.error("Document retrieval failed", error);
        res.status(500).json({ message: "Could not retrieve document" });
    }
});

app.post("/api/admin-login", async (req, res) => {
    try {

        // Get admin login details

        const {
            email,
            password
        } = req.body;

        if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }

        // Find admin

        const admin = await Admin.findOne({
            email: email.trim().toLowerCase()
        });


        // Check admin

        if (!admin) {
            return res.status(400).send(
                "Admin not found"
            );
        }


        // Check admin password

        const passwordMatch = await bcrypt.compare(
            password,
            admin.password
        );


        if (!passwordMatch) {
            return res.status(400).send(
                "Incorrect password"
            );
        }


        res.json({
            message: "Admin login successful",
            token: createAuthToken({ ...admin.toObject(), role: "admin" }),
            user: {
                name: admin.name,
                email: admin.email,
                role: "admin"
            }
        });

    } catch (error) {

        console.log(error);

        res.status(500).send(
            "Admin login failed"
        );
    }
});


// ==================== Admin Service Requests ====================

app.get("/api/admin/dashboard", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const [
            customers,
            mechanics,
            deliveryBoys,
            repairRequests,
            sparePartsOrders,
            pendingRepairs,
            pendingOrders,
            completedRepairs,
            completedOrders,
            recentRepairs,
            recentOrders
        ] = await Promise.all([
            User.countDocuments({ role: "customer" }),
            Mechanic.countDocuments(),
            DeliveryBoy.countDocuments(),
            ServiceRequest.countDocuments(),
            Order.countDocuments(),
            ServiceRequest.countDocuments({ status: { $in: ["Pending", "Assigned", "Accepted", "Mechanic on the way", "Mechanic arrived", "Repair in progress"] } }),
            Order.countDocuments({ status: { $in: ["Pending", "Confirmed", "Delivery boy assigned", "Accepted", "Picked up", "Out for delivery"] } }),
            ServiceRequest.countDocuments({ status: "Completed" }),
            Order.countDocuments({ status: "Delivered" }),
            ServiceRequest.find().sort({ _id: -1 }).limit(5).select("customerEmail vehicle vehicleType problem status"),
            Order.find().sort({ _id: -1 }).limit(5).select("customerEmail partName quantity totalPrice status")
        ]);

        res.json({
            metrics: {
                customers,
                mechanics,
                deliveryBoys,
                repairRequests,
                sparePartsOrders,
                pendingRequests: pendingRepairs + pendingOrders,
                completedRequests: completedRepairs + completedOrders
            },
            recentRepairs,
            recentOrders
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Failed to load admin dashboard" });
    }
});

app.get("/api/admin/requests", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const requests = await ServiceRequest.find()
            .sort({ _id: -1 })
            .populate("customerId", "name email phone")
            .populate("assignedMechanic", "name email phone rating");
        res.json(requests);
    } catch (error) {
        console.error("Admin repair request lookup failed", error);
        res.status(500).json({ message: "Failed to get service requests" });
    }
});

app.get("/api/admin/customers", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const query = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const filter = { role: "customer" };
        if (query) {
            const search = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
            filter.$or = [{ name: search }, { email: search }, { phone: search }];
        }
        const customers = await User.find(filter)
            .select("-password -passwordResetToken -passwordResetExpires")
            .sort({ _id: -1 }).limit(200);
        res.json(customers);
    } catch (error) {
        console.error("Admin customer list failed", error);
        res.status(500).json({ message: "Could not load customers" });
    }
});

app.get("/api/admin/customers/:customerId", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const customer = await User.findOne({ _id: req.params.customerId, role: "customer" })
            .select("-password -passwordResetToken -passwordResetExpires");
        if (!customer) return res.status(404).json({ message: "Customer not found" });
        const [repairRequests, orders] = await Promise.all([
            ServiceRequest.find({ $or: [{ customerId: customer._id }, { customerEmail: customer.email }] }).sort({ _id: -1 }),
            Order.find({ $or: [{ customerId: customer._id }, { customerEmail: customer.email }] }).sort({ _id: -1 })
        ]);
        res.json({ customer, repairRequests, orders });
    } catch (error) {
        console.error("Admin customer details failed", error);
        res.status(500).json({ message: "Could not load customer details" });
    }
});

app.patch("/api/admin/customers/:customerId/status", authenticateToken, requireAdmin, async (req, res) => {
    try {
        if (typeof req.body.active !== "boolean") {
            return res.status(400).json({ message: "Active must be true or false" });
        }
        const customer = await User.findOneAndUpdate(
            { _id: req.params.customerId, role: "customer" },
            { $set: { active: req.body.active } },
            { new: true }
        ).select("-password -passwordResetToken -passwordResetExpires");
        if (!customer) return res.status(404).json({ message: "Customer not found" });
        res.json(customer);
    } catch (error) {
        console.error("Customer status update failed", error);
        res.status(500).json({ message: "Could not update customer status" });
    }
});

app.get("/api/admin/workers/:role", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const Model = workerModel(req.params.role);
        if (!Model) return res.status(400).json({ message: "Worker role must be mechanic or deliveryBoy" });
        const workers = await Model.find().select("-password -passwordResetToken -passwordResetExpires").sort({ _id: -1 }).limit(200);
        res.json(workers);
    } catch (error) {
        console.error("Admin worker list failed", error);
        res.status(500).json({ message: "Could not load workers" });
    }
});

app.patch("/api/admin/workers/:role/:workerId/approval", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const Model = workerModel(req.params.role);
        const { status, rejectionReason = "" } = req.body;
        if (!Model || !["Approved", "Rejected", "Pending"].includes(status)) {
            return res.status(400).json({ message: "Select an allowed worker role and approval status" });
        }
        const worker = await Model.findById(req.params.workerId);
        if (!worker) return res.status(404).json({ message: "Worker not found" });
        worker.approvalStatus = status;
        worker.verified = status === "Approved";
        worker.rejectionReason = status === "Rejected" && typeof rejectionReason === "string" ? rejectionReason.trim() : "";
        if (status !== "Approved") worker.available = false;
        await worker.save();
        res.json({
            id: worker._id,
            name: worker.name,
            role: req.params.role,
            approvalStatus: worker.approvalStatus,
            available: worker.available,
            rejectionReason: worker.rejectionReason
        });
    } catch (error) {
        console.error("Worker approval update failed", error);
        res.status(500).json({ message: "Could not update worker approval" });
    }
});

app.patch("/api/admin/requests/:requestId/assign", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { mechanicId } = req.body;
        const [repair, mechanic] = await Promise.all([
            ServiceRequest.findById(req.params.requestId),
            Mechanic.findById(mechanicId)
        ]);
        if (!repair) return res.status(404).json({ message: "Repair request not found" });
        if (!mechanic || !(mechanic.approvalStatus === "Approved" || mechanic.verified)) {
            return res.status(400).json({ message: "Choose an approved mechanic" });
        }
        if (!mechanic.vehicleTypes.some((type) => type.toLowerCase() === repair.vehicleType.toLowerCase())) {
            return res.status(400).json({ message: "This mechanic does not service that vehicle type" });
        }
        if (["Completed", "Cancelled"].includes(repair.status)) {
            return res.status(400).json({ message: "Completed or cancelled requests cannot be assigned" });
        }
        repair.assignedMechanic = mechanic._id;
        repair.status = "Assigned";
        repair.statusHistory.push({ status: "Assigned", note: `Assigned to ${mechanic.name}` });
        await repair.save();
        res.json(await repair.populate("assignedMechanic", "name email phone rating"));
    } catch (error) {
        console.error("Mechanic assignment failed", error);
        res.status(500).json({ message: "Could not assign mechanic" });
    }
});

app.patch("/api/admin/requests/:requestId/status", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const allowed = [
            "Pending", "Assigned", "Accepted", "Rejected",
            "Mechanic on the way", "Mechanic arrived",
            "Repair in progress", "Completed", "Cancelled"
        ];
        if (!allowed.includes(req.body.status)) return res.status(400).json({ message: "Invalid repair status" });
        const repair = await ServiceRequest.findById(req.params.requestId);
        if (!repair) return res.status(404).json({ message: "Repair request not found" });
        repair.status = req.body.status;
        repair.statusHistory.push({ status: req.body.status, note: "Updated by admin" });
        await repair.save();
        res.json(repair);
    } catch (error) {
        console.error("Repair status update failed", error);
        res.status(500).json({ message: "Could not update repair status" });
    }
});

app.patch("/api/admin/requests/:requestId/quote", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { estimatedCost } = req.body;
        if (!Number.isFinite(estimatedCost) || estimatedCost <= 0) {
            return res.status(400).json({ message: "Enter a repair estimate greater than zero" });
        }
        const repair = await ServiceRequest.findById(req.params.requestId);
        if (!repair) return res.status(404).json({ message: "Repair request not found" });
        if (repair.paymentStatus === "Paid") return res.status(409).json({ message: "A paid repair quote cannot be changed" });
        const pendingPayment = await Payment.exists({ repairRequest: repair._id, status: "Pending" });
        if (pendingPayment && repair.estimatedCost !== estimatedCost) {
            return res.status(409).json({ message: "A payment is already pending for this quote; resolve it before changing the estimate" });
        }
        repair.estimatedCost = estimatedCost;
        repair.paymentStatus = "Pending";
        await repair.save();
        res.json(repair);
    } catch (error) {
        console.error("Repair quote update failed", error);
        res.status(500).json({ message: "Could not update repair quote" });
    }
});

app.get("/api/admin/locations", authenticateToken, requireAdmin, async (_req, res) => {
    try {
        const [mechanics, deliveryBoys] = await Promise.all([
            Mechanic.find({ available: true, approvalStatus: "Approved" }).select("name currentLocation"),
            DeliveryBoy.find({ available: true, approvalStatus: "Approved" }).select("name currentLocation")
        ]);
        const cutoff = Date.now() - 2 * 60 * 1000;
        const locations = [
            ...mechanics.map((worker) => ({
                id: worker._id,
                role: "mechanic",
                name: worker.name,
                latitude: worker.currentLocation?.latitude,
                longitude: worker.currentLocation?.longitude,
                updatedAt: worker.currentLocation?.updatedAt
            })),
            ...deliveryBoys.map((worker) => ({
                id: worker._id,
                role: "deliveryBoy",
                name: worker.name,
                latitude: worker.currentLocation?.latitude,
                longitude: worker.currentLocation?.longitude,
                updatedAt: worker.currentLocation?.updatedAt
            }))
        ].filter((worker) =>
            Number.isFinite(worker.latitude) &&
            Number.isFinite(worker.longitude) &&
            worker.updatedAt &&
            worker.updatedAt.getTime() >= cutoff
        );
        res.json(locations);
    } catch (error) {
        console.error("Live worker locations failed", error);
        res.status(500).json({ message: "Could not load live worker locations" });
    }
});

app.get("/api/admin/orders", authenticateToken, requireAdmin, async (_req, res) => {
    try {
        res.json(await Order.find().sort({ _id: -1 })
            .populate("assignedDeliveryBoy", "name email phone rating")
            .limit(250));
    } catch (error) {
        console.error("Admin order list failed", error);
        res.status(500).json({ message: "Could not load orders" });
    }
});

app.patch("/api/admin/orders/:orderId/assign", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const [order, deliveryBoy] = await Promise.all([
            Order.findById(req.params.orderId),
            DeliveryBoy.findById(req.body.deliveryBoyId)
        ]);
        if (!order) return res.status(404).json({ message: "Order not found" });
        if (!deliveryBoy || deliveryBoy.approvalStatus !== "Approved") {
            return res.status(400).json({ message: "Choose an approved delivery boy" });
        }
        if (order.status === "Delivered" || order.status === "Cancelled") {
            return res.status(400).json({ message: "Completed or cancelled orders cannot be assigned" });
        }
        order.assignedDeliveryBoy = deliveryBoy._id;
        order.status = "Delivery boy assigned";
        order.statusHistory.push({ status: order.status, note: `Assigned to ${deliveryBoy.name}` });
        await order.save();
        res.json(await order.populate("assignedDeliveryBoy", "name email phone rating"));
    } catch (error) {
        console.error("Delivery assignment failed", error);
        res.status(500).json({ message: "Could not assign delivery boy" });
    }
});

app.patch("/api/admin/orders/:orderId/status", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const allowed = ["Pending", "Confirmed", "Delivery boy assigned", "Accepted", "Picked up", "Out for delivery", "Delivered", "Cancelled"];
        if (!allowed.includes(req.body.status)) return res.status(400).json({ message: "Invalid order status" });
        const order = await Order.findById(req.params.orderId);
        if (!order) return res.status(404).json({ message: "Order not found" });
        order.status = req.body.status;
        order.statusHistory.push({ status: order.status, note: "Updated by admin" });
        await order.save();
        res.json(order);
    } catch (error) {
        console.error("Order status update failed", error);
        res.status(500).json({ message: "Could not update order status" });
    }
});

app.get("/api/admin/ratings", authenticateToken, requireAdmin, async (_req, res) => {
    try {
        res.json(await Rating.find().sort({ _id: -1 }).populate("customer", "name email").limit(250));
    } catch (error) {
        console.error("Admin rating list failed", error);
        res.status(500).json({ message: "Could not load ratings" });
    }
});

app.get("/api/admin/complaints", authenticateToken, requireAdmin, async (_req, res) => {
    try {
        res.json(await Complaint.find().sort({ _id: -1 }).limit(250));
    } catch (error) {
        console.error("Admin complaint list failed", error);
        res.status(500).json({ message: "Could not load complaints" });
    }
});

app.patch("/api/admin/complaints/:complaintId", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { status, adminNote = "" } = req.body;
        if (!["Open", "In review", "Resolved"].includes(status)) {
            return res.status(400).json({ message: "Choose Open, In review, or Resolved" });
        }
        const complaint = await Complaint.findByIdAndUpdate(
            req.params.complaintId,
            { $set: { status, adminNote: typeof adminNote === "string" ? adminNote.trim() : "" } },
            { new: true }
        );
        if (!complaint) return res.status(404).json({ message: "Complaint not found" });
        res.json(complaint);
    } catch (error) {
        console.error("Complaint status update failed", error);
        res.status(500).json({ message: "Could not update complaint" });
    }
});

app.get("/api/admin/payments", authenticateToken, requireAdmin, async (_req, res) => {
    try {
        res.json(await Payment.find().sort({ _id: -1 }).populate("customer", "name email").populate("repairRequest", "vehicle problem").limit(250));
    } catch (error) {
        console.error("Admin payment list failed", error);
        res.status(500).json({ message: "Could not load payments" });
    }
});

app.patch("/api/admin/payments/:paymentId/mark-paid", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const payment = await Payment.findOneAndUpdate(
            { _id: req.params.paymentId, method: "COD", status: "Pending" },
            { $set: { status: "Paid" } },
            { new: true }
        );
        if (!payment) return res.status(404).json({ message: "Pending Cash on Delivery payment not found" });
        if (payment.repairRequest) {
            await ServiceRequest.updateOne(
                { _id: payment.repairRequest, paymentStatus: "Pending", status: { $nin: ["Cancelled", "Rejected"] } },
                { $set: { paymentStatus: "Paid" } }
            );
        } else {
            await Order.updateMany(
                { _id: { $in: payment.orders }, status: { $ne: "Cancelled" } },
                { $set: { paymentStatus: "Paid" } }
            );
        }
        res.json(payment);
    } catch (error) {
        console.error("Cash payment update failed", error);
        res.status(500).json({ message: "Could not update payment status" });
    }
});

app.get("/api/admin/profile", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const admin = await Admin.findById(req.authUser.id).select("-password -passwordResetToken -passwordResetExpires");
        if (!admin) return res.status(404).json({ message: "Admin account not found" });
        res.json(admin);
    } catch (error) {
        console.error("Admin profile lookup failed", error);
        res.status(500).json({ message: "Could not load admin profile" });
    }
});

app.patch("/api/admin/profile", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const updates = {};
        if (typeof req.body.name === "string" && req.body.name.trim()) updates.name = req.body.name.trim();
        if (typeof req.body.email === "string" && req.body.email.trim()) {
            const email = req.body.email.trim().toLowerCase();
            const [existingCustomer, existingMechanic, existingDeliveryBoy, existingAdmin] = await Promise.all([
                User.exists({ email }),
                Mechanic.exists({ email }),
                DeliveryBoy.exists({ email }),
                Admin.findOne({ email, _id: { $ne: req.authUser.id } })
            ]);
            if (existingCustomer || existingMechanic || existingDeliveryBoy || existingAdmin) {
                return res.status(409).json({ message: "That email is already in use" });
            }
            updates.email = email;
        }
        const admin = await Admin.findByIdAndUpdate(req.authUser.id, { $set: updates }, { new: true })
            .select("-password -passwordResetToken -passwordResetExpires");
        if (!admin) return res.status(404).json({ message: "Admin account not found" });
        res.json({
            admin,
            token: createAuthToken({ _id: admin._id, email: admin.email, role: "admin" })
        });
    } catch (error) {
        console.error("Admin profile update failed", error);
        res.status(500).json({ message: "Could not update admin profile" });
    }
});

// ==================== Mechanic Registration ====================

app.post("/api/mechanic/register", (_req, res) => {
    res.status(410).json({ message: "Mechanic registration now requires the secure worker registration form" });
});


// ==================== Test Route ====================

app.post("/test", (req, res) => {

    console.log(req.body);

    res.send(
        "Data received successfully"
    );
});

app.use((error, req, res, next) => {
    if (error.type === "entity.too.large") {
        return res.status(413).json({
            message: "Request body is too large. Please upload an image smaller than 5 MB."
        });
    }

    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Invalid JSON request body" });
    }

    return next(error);
});


// ==================== Start Server ====================

assertJwtSecret();

const port = Number(process.env.PORT) || 5000;

app.listen(port, () => {

    console.log(
        `DynaMech server is running on port ${port}`
    );

});
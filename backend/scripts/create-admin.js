require("dotenv").config();

const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const Admin = require("../models/Admin");

async function createAdmin() {
    const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD, MONGO_URI } = process.env;
    if (!MONGO_URI) throw new Error("MONGO_URI must be configured");
    if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
        throw new Error("Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD before creating an admin");
    }
    if (ADMIN_PASSWORD.length < 12) {
        throw new Error("ADMIN_PASSWORD must contain at least 12 characters");
    }

    await mongoose.connect(MONGO_URI);
    const email = ADMIN_EMAIL.trim().toLowerCase();
    const existingAdmin = await Admin.findOne({ email });
    if (existingAdmin) throw new Error(`An admin account already exists for ${email}`);

    await Admin.create({
        name: ADMIN_NAME.trim(),
        email,
        password: await bcrypt.hash(ADMIN_PASSWORD, 12)
    });
    console.log(`Admin account created for ${email}`);
}

createAdmin()
    .catch((error) => {
        console.error(`Admin setup failed: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
    });

# DynaMech

DynaMech is a vehicle-assistance platform built with React, Express, and MongoDB. It has separate customer, mechanic, delivery-partner, and admin experiences.

## Run the project

You need Node.js and MongoDB running on your computer.

1. Copy the backend settings file and set your local values:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

   Open `backend\.env`. Set `MONGO_URI` to your MongoDB connection string and `JWT_SECRET` to a private value with at least 32 characters.
2. In a terminal, start the backend:

   ```powershell
   cd backend
   npm install
   npm start
   ```

3. In a second terminal, start the website:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

4. Open the local address printed by Vite. The frontend uses `http://localhost:5000` for the backend by default. To use another backend address, set `VITE_API_URL` in `frontend/.env`.

The spare-parts inventory is added to MongoDB automatically the first time the catalog is opened. Customers can register vehicles, submit repair requests, follow job and delivery status, shop for parts, place COD or Razorpay orders, pay repair quotes, leave reviews, and contact support.

Mechanics and delivery partners register from `/worker/register` and upload their required documents. An admin must approve each worker before they can accept jobs. Mechanics receive repair requests; delivery partners receive only assigned spare-parts deliveries.

## Optional integrations

Set SMTP values in `backend\.env` to enable password reset emails. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to enable Razorpay checkout; Cash on Delivery works without those keys. Keep provider secrets in the backend environment only. `FRONTEND_URL` is used to build password-reset links. Worker identity documents are stored under `backend\private_uploads` and are served only through authenticated document routes. Worker location sharing uses browser geolocation while the worker is online and has an active job.

## Admin access

Create the first admin account from the `backend` directory. Set these environment variables for the current PowerShell session, then run the setup script:

```powershell
$env:ADMIN_NAME = "DynaMech Admin"
$env:ADMIN_EMAIL = "admin@example.com"
$env:ADMIN_PASSWORD = "Use-a-unique-password-of-at-least-12-characters"
npm run admin:create
```

Remove the temporary variables after setup:

```powershell
Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD
```

Open `/admin/login` in the frontend to sign in. Admin dashboard data is loaded from MongoDB and restricted to admin-authenticated requests. Admins can manage customers and workers, assign jobs, quote repairs, maintain inventory, update order statuses, view live worker locations, review payments and feedback, and resolve complaints. Password recovery by email is not available until an email delivery service is configured.

## Checks

Run these commands from their respective folders:

```powershell
# frontend
npm run lint
npm run build

# backend
npm test
```

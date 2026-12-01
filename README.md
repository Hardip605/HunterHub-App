# HunterHub App — Capacitor Android/PWA Mobile Client & Backend (WIP)

> **Status:** Work in Progress / Active Development

Companion mobile/PWA application and Node.js backend for **HunterHub** (`com.hunterhub.app`).

## Tech Stack
- **Mobile & PWA Client:** Capacitor (`capacitor.config.json`), Web App Manifest + Service Worker (`client/manifest.json`, `client/sw.js`), HTML/CSS/JS client (`client/`)
- **Backend API & Real-Time:** Node.js, Express (`^4.21.0`), Socket.IO (`^4.7.5`), JWT authentication, Multer
- **Database & Payments:** Prisma ORM (`^5.20.0`, SQLite/SQL schema in `backend/prisma/`), Razorpay SDK (`^2.9.8`)

## Setup Notes
1. Configure `backend/.env` (`PORT`, `JWT_SECRET`, `CORS_ORIGINS`, Razorpay test/live keys — excluded from Git).
2. Run database sync & server:
   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma db push
   npm start
   ```
3. See `ANDROID_APK_AND_GCP_DEPLOY.md` for Capacitor Android APK build steps.

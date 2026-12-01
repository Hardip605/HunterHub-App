# HunterHub — Android App (.apk) & Google Cloud Deploy Guide

## 1. Google Cloud (GCP) Backend Hosting (Compute Engine / Cloud Run)
1. Google Cloud Console me ek **e2-micro / e2-small Ubuntu VM** banaye (ya Cloud Run use karein).
2. VM par Node.js 20+ aur PM2 install karein:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs
   sudo npm install -g pm2
   ```
3. `hunter-network/backend` upload karein, `.env` set karein (`PORT=5000`, `JWT_SECRET=<strong-random-secret>`, `CORS_ORIGINS=https://your-domain.com,capacitor://localhost,http://localhost`), aur run karein:
   ```bash
   cd hunter-network/backend
   npm install --production
   pm2 start src/server.js --name hunter-network
   pm2 save
   ```
4. GCP Firewall me TCP port `5000` (ya Nginx + SSL ke sath `443`) allow karein.

---

## 2. Proper Android App (.apk) Build (Capacitor)
Is project me `capacitor.config.json`, `client/manifest.json`, aur `client/sw.js` already configured hain.

### Option A: Capacitor Android APK (Play Store / Direct `.apk`)
1. `hunter-network` root folder me Capacitor CLI & Android platform add karein:
   ```bash
   npm init -y
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
2. `client/app.js` me `API_BASE` ko apne live Google Cloud HTTPS URL par point karein (e.g., `https://api.yourdomain.com/api`).
3. Android Studio me open karein ya Gradle se direct `.apk` build karein:
   ```bash
   npx cap open android
   # Ya CLI se debug/release APK:
   cd android
   ./gradlew assembleDebug
   # Output: android/app/build/outputs/apk/debug/app-debug.apk
   ```

### Option B: Instant Installable App (PWA — Bina Android Studio ke)
- Live HTTPS URL (Google Cloud) par `https://yourdomain.com/app` Chrome (Android) me open karein -> **Menu (⋮) -> "Install app" / "Add to Home screen"**.
- Ye phone me standalone app icon ke sath bina browser bar ke khulega.

# CURATED — PWA Marketplace App

A premium local marketplace PWA built with the "Quiet Utility" design system.

## Screens
- **Discover** — Hero search, categories, featured listings, nearby items
- **Search** — Full-text search with category filters
- **Item Details** — Full listing view, seller info, make offer
- **Post an Item** — Multi-step listing form
- **My Listings** — Active / Sold / Saved tabs

## Tech Stack
- Pure HTML + CSS + Vanilla JS (no build step needed)
- Tailwind CSS via CDN
- Google Fonts: Manrope + Inter
- Material Symbols Outlined icons
- Service Worker for offline support
- Web App Manifest for installability

---

## 🚀 Run Locally

```bash
# Option 1 — Python (no install needed)
python3 -m http.server 8080
# Open: http://localhost:8080

# Option 2 — Node
npx serve .
```

> ⚠️ Service workers require HTTPS or localhost. Always test on localhost or a proper domain.

---

## 📱 Build Android App (TWA — Trusted Web Activity)

### Method A: Bubblewrap (Google's official CLI)
```bash
npm install -g @bubblewrap/cli
bubblewrap init --manifest https://your-domain.com/manifest.json
bubblewrap build
```
This generates a signed APK and AAB for the Play Store.

### Method B: PWA Builder (easiest — no coding)
1. Deploy your PWA to HTTPS (Vercel/Netlify free tier)
2. Go to **https://www.pwabuilder.com**
3. Enter your URL → click "Build My PWA"
4. Download → "Android" package
5. You get a ready-to-upload `.aab` file for Google Play

### Requirements
- A domain with HTTPS
- A `/.well-known/assetlinks.json` file (Bubblewrap/PWABuilder generates this)
- Google Play Developer account ($25 one-time)

---

## 🍎 Build iOS App (WKWebView wrapper)

### Method A: PWA Builder (recommended)
1. Same as Android above — PWABuilder also generates an Xcode project
2. Download → "iOS" package
3. Open in Xcode, set your Bundle ID and Apple Developer Team
4. Archive → distribute to App Store

### Method B: Capacitor (if you want native plugins later)
```bash
npm install -g @capacitor/cli
npm init @capacitor/app
npx cap add ios
npx cap add android
npx cap copy
npx cap open ios      # Opens in Xcode
npx cap open android  # Opens in Android Studio
```

Then in `capacitor.config.json`:
```json
{
  "appId": "com.yourname.curated",
  "appName": "CURATED",
  "webDir": ".",
  "server": { "url": "https://your-domain.com" }
}
```

### Method C: Expo (if converting to React Native later)
Use the existing HTML as design reference, rebuild in React Native.

---

## 🌐 Deploy to HTTPS (required for PWA install + stores)

### Vercel (recommended — free)
```bash
npm install -g vercel
vercel deploy
```

### Netlify
```bash
npm install -g netlify-cli
netlify deploy --prod --dir .
```

### GitHub Pages
Push to GitHub → Settings → Pages → Deploy from branch `main` → `/root`
Custom domain with HTTPS auto-configured via GitHub.

---

## 📦 File Structure
```
curated-pwa/
├── index.html          ← Full app (single file)
├── manifest.json       ← PWA manifest (install + store metadata)
├── sw.js               ← Service worker (offline, caching)
├── icons/
│   ├── icon-192.png    ← Required for Android install banner
│   └── icon-512.png    ← Required for Play Store
└── README.md
```

---

## ✅ PWA Checklist
- [x] Web App Manifest with icons
- [x] Service Worker (offline support)
- [x] HTTPS-ready
- [x] Responsive / mobile-first
- [x] Safe area insets (iPhone notch support)
- [x] `apple-mobile-web-app-capable` meta tags
- [x] Theme color
- [x] App shortcuts
- [ ] Push notifications (stub in SW — needs backend)
- [ ] Real backend API (replace mock data in JS)

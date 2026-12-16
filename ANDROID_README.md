# Brittian Bite POS: Android app

The Android app is the same POS web app, bundled inside a Capacitor shell. It talks to the live server
(`https://pos.mediumminds.com/api`) with the same login token as the website, and keeps the same offline
data and sync on the tablet. It never connects to MySQL directly.

The website, the server and the Hostinger auto-deploy do not use anything in this guide. Hostinger only runs
`npm run build`; the Android commands below are separate and are run on your own computer.

| What | Where |
| --- | --- |
| App id | `com.mediumminds.brittianbite` |
| App name | Brittian Bite POS |
| Capacitor config | `capacitor.config.ts` |
| Android Studio project | `android/` |
| API address used by the app | `client/.env.android` (`VITE_API_BASE`) |
| Printing and CSV sharing | `android/app/src/main/java/com/mediumminds/brittianbite/PosNativePlugin.java` |

## 1. One-time setup on your computer

1. Install **Node.js 22.12 or newer**.
2. Install **Android Studio** (latest). On first start, let it install the Android SDK.
3. In Android Studio: **More Actions > SDK Manager > SDK Platforms**, tick **Android 16 (API 37)** or the newest listed. Under **SDK Tools**, tick **Android SDK Build-Tools** and **Android SDK Platform-Tools**. Click **Apply**.
4. In a terminal in the project folder (`POS-Software`):

   ```
   npm install
   ```

## 2. Build the web part into the app

Run this every time the POS code changes, before running or building the app:

```
npm run android:sync
```

This makes the app copy of the web app in `dist/android` (pointing at the live API), and copies it into
`android/app/src/main/assets/public`. The normal web build (`npm run build`) is not affected.

## 3. Run on a tablet (USB)

1. On the tablet: **Settings > About tablet**, tap **Build number** 7 times. This enables Developer options.
2. **Settings > System > Developer options**: turn on **USB debugging**.
3. Connect the tablet with a USB cable. On the tablet, tap **Allow** on the "Allow USB debugging?" message.
4. On the computer:

   ```
   npm run android:sync
   npm run android:open
   ```

   Android Studio opens the `android` folder. Wait until **Gradle sync** finishes (bottom status bar).
5. In the toolbar, choose your tablet in the device list, then click the green **Run** button (▶).
6. The app installs and opens. Log in with your normal PIN or username and password.

## 4. Build a debug APK (to install by hand)

1. `npm run android:sync`, then `npm run android:open`.
2. Android Studio menu: **Build > Build App Bundle(s) / APK(s) > Build APK(s)**.
3. When it finishes, click **locate** in the message. The file is
   `android/app/build/outputs/apk/debug/app-debug.apk`.
4. Copy it to the tablet (USB, Google Drive or WhatsApp to yourself) and open it. Allow
   **Install unknown apps** for the app you opened it from when Android asks.

A debug APK is for testing. For the restaurant tablets, use a signed release APK (next section).

## 5. Build a signed release APK

You need a **signing key** (a `.jks` file). Make it once and keep it safe: every later update of the app
must be signed with the same key, or Android refuses to install it over the old one.
Never put the `.jks` file or its passwords in the project or in git (`.gitignore` already blocks `*.jks`
and `*.keystore`).

1. `npm run android:sync`, then `npm run android:open`.
2. Before each new release, raise the version in `android/app/build.gradle`:
   `versionCode` (whole number, +1 every release) and `versionName` (e.g. `"1.1"`).
3. Menu: **Build > Generate Signed App Bundle or APK…** > choose **APK** > **Next**.
4. First time only: **Create new…**
   - Key store path: a folder **outside** the project, e.g. `Documents\keys\brittianbite.jks`
   - Choose a password for the key store and for the key (alias e.g. `brittianbite`)
   - Validity: 25 years or more; fill in at least your name and organisation
   - **OK**
   Later releases: **Choose existing…** and pick the same `.jks` file.
5. Enter the passwords > **Next** > Build variant **release** > **Create**.
6. The file is `android/app/release/app-release.apk`. Install it on the tablets as in section 4.

Back up the `.jks` file and its passwords (for example in a password manager). If they are lost, the
app can no longer be updated; it must be uninstalled and installed again as a new app, which deletes the
tablet's offline data.

## 6. Good to know

- **Roles** work exactly as on the website. The owner sees only the mobile dashboard; order takers see only
  order taking; kitchen sees the kitchen screen.
- **Screen**: phones stay in portrait. Tablets can be used in portrait or landscape.
- **Offline**: menu, pictures and the app itself are inside the APK. Orders taken offline are saved on the
  tablet and sync when the internet is back, as on the website. The first login on a new tablet needs internet.
- **Printing**: receipts, bills, kitchen tickets and reports open **Android's print dialog**. To print on a
  thermal printer, install the printer's Android print service app (from the printer maker, or a generic
  ESC/POS print service), then choose that printer in the dialog. The receipt paper size (80 or 58 mm) follows
  **Settings > Receipt paper width**. Reports print on A4 or can be saved as PDF.
- **CSV exports** open Android's share sheet (WhatsApp, Gmail, Drive, Files…).
- **App updates**: after changing the POS code, the website updates by itself after the Hostinger deploy,
  but the app only changes when you build and install a new APK (sections 2 and 5).
- **Another server**: change `VITE_API_BASE` in `client/.env.android`, then `npm run android:sync` and rebuild.
  The server must allow the app in its CORS list (`https://localhost` and `capacitor://localhost` in
  `server/src/index.ts`).

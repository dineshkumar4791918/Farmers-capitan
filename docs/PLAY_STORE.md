# Play Store build (Capacitor)

The Play Store app is the same web build wrapped in a native Android shell by
[Capacitor](https://capacitorjs.com). Nothing in `src/` changes: the shell loads
`dist/` from inside the APK at `https://localhost`, so IndexedDB, the service
worker, localStorage and the cloud backup behave exactly as they do in Chrome.
The web version on Vercel keeps deploying as before.

Files that matter:

| Path                                            | What it is                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `capacitor.config.ts`                           | App id `com.farmerscaptain.app`, name "Farmers Captain", web dir `dist`, `https` scheme                       |
| `android/`                                      | The generated Android Studio project (committed). Gradle build outputs and the copied web assets are ignored. |
| `android/app/src/main/res/mipmap-*`             | Launcher icons, made from `public/icon-512.png`                                                               |
| `android/app/src/main/res/drawable*/splash.png` | Splash screens (cream background, icon centred)                                                               |

## One-time setup

1. Install [Android Studio](https://developer.android.com/studio) (it brings the
   Android SDK and a JDK). Open it once and let it finish downloading the SDK.
2. `npm install` in this repository.

## Build a release

```
npm run cap:sync            # builds dist/ and copies it into android/
npx cap open android        # or open the android/ folder in Android Studio
```

In Android Studio:

1. Wait for the Gradle sync to finish.
2. Bump `versionCode` and `versionName` in `android/app/build.gradle` (Play
   rejects an upload whose `versionCode` is not higher than the last one).
3. **Build → Generate Signed Bundle / APK → Android App Bundle**. The first time,
   create a keystore (**Create new…**), and keep the file and both passwords
   somewhere safe: every future update must be signed with the same key or Play
   will refuse it. The keystore is not in the repository.
4. Choose the `release` build variant. The `.aab` lands in
   `android/app/release/`.
5. Upload the `.aab` in [Play Console](https://play.google.com/console) under
   the app → Production (or Internal testing first) → Create new release.

To try it on a phone without the store: plug the phone in with USB debugging on
and press **Run** in Android Studio, or build an APK the same way and copy it
over.

## Updating the app

Every release is just `npm run cap:sync`, a `versionCode` bump, and a new
signed bundle. The web files inside the bundle are whatever `npm run build`
produced, so the store app and the website are always the same code.

The `android/` project only needs regenerating if Capacitor itself is upgraded
(`npx cap migrate`) or the folder is deleted (`npm run cap:add:android`). Do
not edit the copied files under `android/app/src/main/assets/public`; they are
overwritten on every sync.

## Icon and splash

The launcher icons and splash screens in `android/app/src/main/res` were
rendered from `public/icon-512.png` (green `#2f6b3a` background, cream dome).
The adaptive icon background colour is in
`android/app/src/main/res/values/ic_launcher_background.xml`.

To regenerate them after changing the icon, use Capacitor's asset tool without
adding it to the project:

```
mkdir -p assets
cp public/icon-512.png assets/icon-only.png       # 1024×1024 recommended
cp public/icon-512.png assets/icon-foreground.png
cp public/icon-512.png assets/splash.png           # 2732×2732 recommended
npx --yes @capacitor/assets generate --android --iconBackgroundColor '#2f6b3a' --splashBackgroundColor '#f6f4ee'
rm -rf assets
```

The tool writes every density into `android/app/src/main/res`. Commit the result.

## Play listing notes

- Category: Productivity (or Business). Content rating: everyone.
- The privacy policy link Play asks for can point at the app's own
  **More → Privacy & data** text: all data stays on the phone unless cloud
  backup is switched on; no analytics; no ads.
- Data safety form: data is not collected or shared. If cloud backup is
  enabled in the build (`VITE_SUPABASE_*` set), declare "email address" and
  "app data" as collected, encrypted in transit, user can request deletion
  (More → Privacy & data → Delete my farm from the cloud).
- Screenshots: the demo farm ("Try with a demo farm" on the setup screen)
  gives a full farm to screenshot on any phone.

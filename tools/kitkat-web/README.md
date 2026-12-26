# PhoneBox KitKat (Android 4.4 / API 19) Web Build

Compiles `android/app/src/main/assets/www/` into Chromium 30/33-compatible assets under
`android/app/src/kitkat/assets/www/` (gitignored; automatically invoked by Gradle's `buildKitkatWeb` task).

## Prerequisites

- Node.js 20+ (`cd tools/kitkat-web && npm ci`)
- JDK 17 (`JAVA_HOME=/home/adzard/.jdks/jdk-17` on machines whose default `java` is JRE/JDK 25+)
- Android SDK

## Commands

Run the web-compat tests:

```sh
cd tools/kitkat-web
npm test
```

Lint, run Android unit tests, and build the KitKat debug APK:

```sh
cd android
./gradlew lintKitkatDebug testKitkatDebugUnitTest assembleKitkatDebug
```

Install onto a USB-connected KitKat tablet (with USB debugging enabled) and watch logs:

```sh
adb install -r android/app/build/outputs/apk/kitkat/debug/app-kitkat-debug.apk
adb logcat -s PhoneBox PhoneBoxWeb chromium
```

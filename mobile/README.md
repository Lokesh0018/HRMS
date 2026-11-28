# SHM HRMS — Mobile App

React Native (Expo) app for the SHM HRMS. It talks to the live backend at
`https://hrms.shmtechnologies.com` (configurable in `app.json` → `expo.extra.apiBaseUrl`).

| | |
|---|---|
| Framework | Expo SDK 58 · React Native 0.88 · Expo Router · TypeScript |
| Platforms | Android (min 7.0) and iOS (min 13) |
| Auth | Bearer token (returned by `/api/auth/login` for `x-client: mobile`), stored in `expo-secure-store` |
| Push | Expo push → FCM (Android) / APNs (iOS); token registered at `/api/push/register-device` |

## v1 features (employee)
- Login (all roles) with the stable device fingerprint the backend binds to
- Home dashboard (today's attendance, leave balance, open tasks, reward points)
- **Attendance** — face-verified, geofenced punch in/out (camera photo + GPS → `/api/attendance/check-in|out`, verified server-side)
- **Leave** — balance, apply, track approvals
- **Tasks** — view, start, submit reports
- **Pay** — monthly payslip summary
- **Profile** — account details, enable/disable device notifications, sign out

Admin features and face *enrollment* are web-only for now (v2).

## Run it (development)
```bash
cd mobile
npm install            # if not already
npx expo start         # scan the QR with Expo Go (Android) to try instantly*
```
\* Push notifications and the camera need a real build (Expo Go is fine for everything else).

Android emulator against a **local** backend: set `expo.extra.apiBaseUrl` to `http://10.0.2.2:5000`.

## Build an installable APK (Android)
Requires a free Expo account.
```bash
cd mobile
npm i -g eas-cli            # once
eas login                  # once
eas init                   # once — creates the EAS project and fills extra.eas.projectId
eas build -p android --profile preview
```
EAS builds in the cloud and returns an **APK download link** you can install on any device.
For the Play Store use `--profile production` (builds an `.aab`).

## Build for iOS
```bash
eas build -p ios --profile preview   # needs an Apple Developer account ($99/yr)
```

## Push notifications
The backend already sends to mobile devices: any HRMS event that triggers a web
notification (leave/attendance decisions, task assignments, payslips, etc.) now
also pushes to every registered mobile device via Expo. The app registers its push
token automatically after login and when you toggle notifications in Profile.

> After `eas init`, `extra.eas.projectId` is set; this is required for push tokens
> on a standalone build.

## Configuration notes
- `app.json` → `expo.extra.apiBaseUrl` — backend URL
- Android package / iOS bundle id: `com.shmtechnologies.hrms`
- Permissions requested: Camera, Location (when in use), Notifications

This is a new [**React Native**](https://reactnative.dev) project, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli).

# Getting Started

> **Note**: Make sure you have completed the [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide before proceeding.

## Step 1: Start the backend

Install dependencies in the repository root and in `backend`. Set up `backend/.env` using `backend/.env.example` as a template. `MONGODB_URI` must point to an authorized development replica set or sharded cluster. Set `JWT_SECRET` to a development signing secret. `MONGODB_DB` selects the database and defaults to `school_management`. `PORT` defaults to `5000`. The backend loads `backend/.env` when launched from the backend directory. Values already in the process environment take precedence.

Start the backend in its own terminal:

```cmd
cd backend
npm run dev
```

The backend requires the configured development MongoDB replica set or sharded cluster. It is not started automatically by the Android command. It listens on port 5000 by default.

## Step 2: Build and run on Android

From the repository root, use either standard command:

```cmd
yarn android
```

```cmd
npm run android
```

Both commands use the same repository-owned startup script. It selects the normal `com.schoolmanagementsystem` debug application, configures the development API origin, adds an ADB reverse route for a connected device, and lets the React Native CLI start or reuse Metro, preferring port 8081. A running Metro instance is reused only when its development API origin matches; otherwise the script selects the next available port automatically. With no connected device, the default origin supports the standard Android emulator. A custom non-test development origin can still be supplied through `SCHOOL_APP_DEV_API_ORIGIN` when needed. No API origin needs to be set for the ordinary local setup.

The Android command does not start MongoDB or the backend. `npm run dev` remains the existing combined backend-and-Metro supervisor; `npm --prefix backend run dev` starts only the backend and `npm --prefix backend run dev:watch` enables backend restart on source edits. If you use the combined supervisor, start it with a development origin compatible with your device before Metro loads the app. Use `Ctrl+C` in the owning terminal to stop its processes.

If login cannot reach the API, first check `http://127.0.0.1:5000/` on the development PC. A `200` confirms the HTTP listener. If startup reports `EADDRINUSE`, inspect the owner with `Get-NetTCPConnection -LocalPort 5000 -State Listen` and close the known owner through its own terminal or application. MongoDB startup errors require checking the configured deployment, network access and database permissions.

## Optional isolated Android acceptance build

For the isolated B2-6B test backend and its separate app data/package, use `yarn android:acceptance` or `npm run android:acceptance` only while the isolated backend and Metro environment are available. This selects `com.schoolmanagementsystem.g4e2b2_6b_test`, prefers port 8083, and forces the loopback test API on port 4100. These values are forced by the opt-in command and are never used by ordinary `yarn android` or `npm run android`.

## Step 3: Build and run your iOS app

### iOS

For iOS, remember to install CocoaPods dependencies (this only needs to be run on first clone or after updating native deps).

The first time you create a new project, run the Ruby bundler to install CocoaPods itself:

```sh
bundle install
```

Then, and every time you update your native dependencies, run:

```sh
bundle exec pod install
```

For more information, please visit [CocoaPods Getting Started guide](https://guides.cocoapods.org/using/getting-started.html).

```sh
# Using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up correctly, you should see your new app running in the Android Emulator, iOS Simulator, or your connected device.

This is one way to run your app — you can also build it directly from Android Studio or Xcode.

## Step 4: Modify your app

Now that you have successfully run the app, let's make changes!

Open `App.tsx` in your text editor of choice and make some changes. When you save, your app will automatically update and reflect these changes — this is powered by [Fast Refresh](https://reactnative.dev/docs/fast-refresh).

When you want to forcefully reload, for example to reset the state of your app, you can perform a full reload:

- **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Dev Menu**, accessed via <kbd>Ctrl</kbd> + <kbd>M</kbd> (Windows/Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (macOS).
- **iOS**: Press <kbd>R</kbd> in iOS Simulator.

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [docs](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you're having issues getting the above steps to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.

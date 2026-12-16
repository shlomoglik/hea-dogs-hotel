export function assertIsolated() {
  if (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== 'demo-hea-boarding' ||
    process.env.GCLOUD_PROJECT !== 'demo-hea-boarding' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8180'
  ) {
    throw new Error('Tests require both local emulators and the demo project');
  }
}

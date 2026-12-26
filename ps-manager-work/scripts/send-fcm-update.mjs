
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

const projectId = process.env.FIREBASE_PROJECT_ID;
const version = process.env.APP_VERSION;
const versionCode = process.env.APP_VERSION_CODE;

if (!projectId || !version || !versionCode) {
  throw new Error(
    'Missing FIREBASE_PROJECT_ID, APP_VERSION or APP_VERSION_CODE'
  );
}

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  throw new Error('GOOGLE_APPLICATION_CREDENTIALS is not configured.');
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

const message = {
  topic: 'grindxgaming-updates',

  notification: {
    title: 'GRINDxGAMING Manager update available',
    body: `Version ${version} is ready. Open Firebase App Tester to install it.`,
  },

  data: {
    type: 'app_update',
    version: String(version),
    versionCode: String(versionCode),
  },

  android: {
    priority: 'high',
  },
};

const response = await getMessaging().send(message);

console.log('FCM notification sent successfully:', response);

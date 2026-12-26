
import { Capacitor } from '@capacitor/core';
import { FirebaseMessaging } from '@capacitor-firebase/messaging';

const UPDATE_TOPIC = 'grindxgaming-updates';

export async function setupFirebaseMessaging(): Promise<() => void> {
  if (Capacitor.getPlatform() !== 'android') {
    return () => {};
  }

  let notificationListener:
    | Awaited<ReturnType<typeof FirebaseMessaging.addListener>>
    | undefined;

  let actionListener:
    | Awaited<ReturnType<typeof FirebaseMessaging.addListener>>
    | undefined;

  try {
    // Listen for notifications received while the app is open.
    notificationListener = await FirebaseMessaging.addListener(
      'notificationReceived',
      (event) => {
        console.log('FCM notification received:', event.notification.title);
      }
    );

    // Listen when a user taps an update notification.
    actionListener = await FirebaseMessaging.addListener(
      'notificationActionPerformed',
      (event) => {
        console.log('FCM notification tapped:', event.notification.title);
      }
    );

    // Check notification permission.
    const permission = await FirebaseMessaging.checkPermissions();

    let receivePermission = permission.receive;

    if (receivePermission !== 'granted') {
      const requested = await FirebaseMessaging.requestPermissions();
      receivePermission = requested.receive;
    }

    if (receivePermission !== 'granted') {
      console.warn('Notification permission was not granted.');
      return () => {
        void notificationListener?.remove();
        void actionListener?.remove();
      };
    }

    // Register the device with Firebase.
    const tokenResult = await FirebaseMessaging.getToken();

    if (!tokenResult.token) {
      throw new Error('Firebase did not return an FCM token.');
    }

    // Subscribe this device to app update notifications.
    await FirebaseMessaging.subscribeToTopic({
      topic: UPDATE_TOPIC,
    });

    console.log('Successfully subscribed to GRINDxGAMING updates.');
  } catch (error) {
    console.error('Firebase Messaging setup failed:', error);
  }

  return () => {
    void notificationListener?.remove();
    void actionListener?.remove();
  };
}

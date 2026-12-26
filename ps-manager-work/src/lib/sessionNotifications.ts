
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Playstation } from '../types';

const NOTIFICATION_ID_BASE = 1_000_000;
const NOTIFICATION_ID_LIMIT = 2_000_000;
const CHANNEL_ID = 'default';

export function getSessionExpiry(item: Playstation): number {
  if (!item.StartTime || item.ActiveDurationMinutes == null) {
    return NaN;
  }

  const normalized = item.StartTime.includes('T')
    ? item.StartTime
    : item.StartTime.replace(' ', 'T');

  return new Date(normalized).getTime() +
    Number(item.ActiveDurationMinutes) * 60_000;
}

export function getSessionNotificationId(item: Playstation): number {
  const sessionId = Number(item.ActiveSessionID || item.PlayStationID);

  return NOTIFICATION_ID_BASE +
    (Math.abs(sessionId) % 1_000_000);
}

export async function ensureNotificationPermissions(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false;

  let permission = await LocalNotifications.checkPermissions();

  if (permission.display !== 'granted') {
    permission = await LocalNotifications.requestPermissions();
  }

  return permission.display === 'granted';
}

export async function scheduleSessionNotification(
  item: Playstation,
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;

  const expiry = getSessionExpiry(item);
  if (!Number.isFinite(expiry)) return;

  const permitted = await ensureNotificationPermissions();

  if (!permitted) {
    console.warn('[Session Notification] Notification permission not granted.');
    return;
  }

  const id = getSessionNotificationId(item);

    // If this session's notification was already delivered, don't alert again
  // merely because the app was reopened after the session expired.
  if (expiry <= Date.now()) {
    const delivered = await LocalNotifications.getDeliveredNotifications();

    if (delivered.notifications.some(notification => notification.id === id)) {
      return;
    }
  }

  // Remove an older pending or delivered notification for this session.
  await LocalNotifications.cancel({
    notifications: [{ id }],
  });

  await LocalNotifications.removeDeliveredNotificationsById({
    ids: [id],
  });

  const deliveryTime = Math.max(expiry, Date.now() + 1500);

  const result = await LocalNotifications.schedule({
    notifications: [
      {
        id,
        title: 'GRINDxGAMING — Session Time Up!',
        body: `${item.PlayStationName}: booked gaming time has ended.`,
        schedule: {
          at: new Date(deliveryTime),
          allowWhileIdle: true,
        },
        channelId: CHANNEL_ID,
        autoCancel: true,
        foreground: true,
        isExactNotification: true,
        extra: {
          PlayStationID: item.PlayStationID,
          ActiveSessionID: item.ActiveSessionID,
        },
      },
    ],
  });

  if (result.warning) {
    console.warn('[Session Notification] Scheduling warning:', result.warning);
  }
}

export async function cancelSessionNotification(
  item: Playstation,
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;

  const id = getSessionNotificationId(item);

  await LocalNotifications.cancel({
    notifications: [{ id }],
  });

  await LocalNotifications.removeDeliveredNotificationsById({
    ids: [id],
  });
}

export async function removeStaleSessionNotifications(
  activeNotificationIds: Set<number>,
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;

  const pending = await LocalNotifications.getPending();

  const stalePendingIds = pending.notifications
    .map(notification => notification.id)
    .filter(id =>
      id >= NOTIFICATION_ID_BASE &&
      id < NOTIFICATION_ID_LIMIT &&
      !activeNotificationIds.has(id)
    );

  if (stalePendingIds.length) {
    await LocalNotifications.cancel({
      notifications: stalePendingIds.map(id => ({ id })),
    });
  }

  const delivered = await LocalNotifications.getDeliveredNotifications();

  const staleDeliveredIds = delivered.notifications
    .map(notification => notification.id)
    .filter(id =>
      id >= NOTIFICATION_ID_BASE &&
      id < NOTIFICATION_ID_LIMIT &&
      !activeNotificationIds.has(id)
    );

  if (staleDeliveredIds.length) {
    await LocalNotifications.removeDeliveredNotificationsById({
      ids: staleDeliveredIds,
    });
  }
}

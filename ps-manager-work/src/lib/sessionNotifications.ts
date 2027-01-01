import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Playstation } from '../types';

const NOTIFICATION_ID_BASE = 1_000_000;
const NOTIFICATION_ID_LIMIT = 2_000_000;

interface SessionAlertPlugin {
  schedule(options: {
    id: number;
    expiry: number;
    title: string;
    body: string;
    consoleId: number;
    consoleName: string;
    durationMinutes: number;
  }): Promise<void>;

  cancel(options: { id: number }): Promise<void>;

  cancelStale(options: {
    activeIds: number[];
  }): Promise<void>;
}

const SessionAlert = registerPlugin<SessionAlertPlugin>('SessionAlert');
let permissionRequest: Promise<boolean> | null = null;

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

  if (!permissionRequest) {
    permissionRequest = (async () => {
      let permission = await LocalNotifications.checkPermissions();

      if (permission.display !== 'granted') {
        permission = await LocalNotifications.requestPermissions();
      }

      return permission.display === 'granted';
    })().catch((error) => {
      permissionRequest = null;
      throw error;
    });
  }

  const granted = await permissionRequest;

  if (!granted) {
    permissionRequest = null;
  }

  return granted;
}

export async function scheduleSessionNotification(
  item: Playstation,
): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true;

  const expiry = getSessionExpiry(item);
  if (!Number.isFinite(expiry)) return false;

  const permitted = await ensureNotificationPermissions();

  if (!permitted) {
    console.warn('[Session Notification] Permission not granted.');
    return false;
  }

  const id = getSessionNotificationId(item);

  await SessionAlert.schedule({
    id,
    expiry,
    title: 'GRINDxGAMING - Session Time Up!',
    body: `${item.PlayStationName}: booked gaming time has ended.`,
    consoleId: item.PlayStationID,
    consoleName: item.PlayStationName,
    durationMinutes: Number(item.ActiveDurationMinutes || 0),
  });

  return true;
}

export async function cancelSessionNotification(
  item: Playstation,
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;

  const id = getSessionNotificationId(item);
  await SessionAlert.cancel({ id });
}

export async function removeStaleSessionNotifications(
  activeNotificationIds: Set<number>,
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;

  const activeIds = Array.from(activeNotificationIds);

  await SessionAlert.cancelStale({ activeIds });

  // Also clean up any old notifications created by the previous implementation.
  const pending = await LocalNotifications.getPending();

  const stalePendingIds = pending.notifications
    .map((notification) => notification.id)
    .filter(
      (id) =>
        id >= NOTIFICATION_ID_BASE &&
        id < NOTIFICATION_ID_LIMIT &&
        !activeNotificationIds.has(id),
    );

  if (stalePendingIds.length) {
    await LocalNotifications.cancel({
      notifications: stalePendingIds.map((id) => ({ id })),
    });
  }

  const delivered = await LocalNotifications.getDeliveredNotifications();

  const staleDeliveredIds = delivered.notifications
    .map((notification) => notification.id)
    .filter(
      (id) =>
        id >= NOTIFICATION_ID_BASE &&
        id < NOTIFICATION_ID_LIMIT &&
        !activeNotificationIds.has(id),
    );

  if (staleDeliveredIds.length) {
    await LocalNotifications.removeDeliveredNotificationsById({
      ids: staleDeliveredIds,
    });
  }
}

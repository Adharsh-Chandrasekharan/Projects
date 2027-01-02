import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../Redux/store';
import { Playstation } from '../types';
import {
  getSessionExpiry,
  getSessionNotificationId,
  removeStaleSessionNotifications,
  scheduleSessionNotification,
} from '../lib/sessionNotifications';

interface AlarmItem {
  key: string;
  consoleName: string;
}

const SessionAlarm: React.FC = () => {
  const playstations = useSelector(
    (state: RootState) => state.playstation.playstations,
  );

  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const activeAlarmKeys = useRef<Set<string>>(new Set());
  const scheduledExpiries = useRef<Map<number, number>>(new Map());
  const notificationQueue = useRef<Promise<void>>(Promise.resolve());

  // Native Android notifications: schedule once, update when expiry changes,
  // cancel while paused/completed, and reschedule after resume.
  useEffect(() => {
    let cancelled = false;

    const syncNotifications = async () => {
      const activeSessions = playstations.filter(
        (item): item is Playstation & {
          StartTime: string;
          ActiveDurationMinutes: number;
        } =>
          !item.IsAvailable &&
          Boolean(item.StartTime) &&
          item.ActiveDurationMinutes != null,
      );

      // Paused sessions must not keep an expiry alarm. Their notification IDs
      // are intentionally left out so stale-cleanup cancels any pending alarm.
      const notifiableSessions = activeSessions.filter(
        (item) => !item.IsPaused && Number.isFinite(getSessionExpiry(item)),
      );

      const activeNotificationIds = new Set(
        notifiableSessions.map(getSessionNotificationId),
      );

      try {
        await removeStaleSessionNotifications(activeNotificationIds);
      } catch (error) {
        console.error(
          '[Session Notification] Could not remove stale notifications:',
          error,
        );
      }

      if (cancelled) return;

      for (const item of notifiableSessions) {
        if (cancelled) return;

        const id = getSessionNotificationId(item);
        const expiry = getSessionExpiry(item);

        if (!Number.isFinite(expiry)) continue;

        // Do not reschedule unchanged sessions on every Redux refresh.
        if (scheduledExpiries.current.get(id) === expiry) continue;

        try {
          const scheduled = await scheduleSessionNotification(item);

          if (!cancelled && scheduled) {
            scheduledExpiries.current.set(id, expiry);
          }
        } catch (error) {
          // Keep other sessions working even if one notification fails.
          console.error(
            `[Session Notification] Could not schedule console ${item.PlayStationID}:`,
            error,
          );
        }
      }

      // Forget sessions that are no longer active, paused, or completed.
      for (const id of Array.from(scheduledExpiries.current.keys())) {
        if (!activeNotificationIds.has(id)) {
          scheduledExpiries.current.delete(id);
        }
      }
    };

    // Serialize sync passes so an in-flight schedule can never complete after
    // a later pause/completion cancellation for the same session.
    const queuedSync = notificationQueue.current.then(syncNotifications, syncNotifications);
    notificationQueue.current = queuedSync.catch(() => undefined);
    void queuedSync.catch((error) => {
      console.error('[Session Notification] Could not sync notifications:', error);
    });

    return () => {
      cancelled = true;
    };
  }, [playstations]);

  // Keep the existing in-app expired-session display.
  useEffect(() => {
    const activeSessions = playstations.filter(
      (item): item is Playstation & {
        StartTime: string;
        ActiveDurationMinutes: number;
      } =>
        !item.IsAvailable &&
        Boolean(item.StartTime) &&
        item.ActiveDurationMinutes != null,
    );

    const sessionKey = (item: Playstation) =>
      String(
        item.ActiveSessionID ?? `${item.PlayStationID}-${item.StartTime}`,
      );

    const currentSessionKeys = new Set(activeSessions.map(sessionKey));

    activeAlarmKeys.current.forEach((key) => {
      if (!currentSessionKeys.has(key)) {
        activeAlarmKeys.current.delete(key);
      }
    });

    const checkExpiredSessions = () => {
      const now = Date.now();
      const expiredKeys = new Set<string>();
      const candidates: AlarmItem[] = [];

      for (const item of activeSessions) {
        const key = sessionKey(item);
        const expiry = getSessionExpiry(item);

        if (Number.isFinite(expiry) && now >= expiry) {
          expiredKeys.add(key);
          candidates.push({ key, consoleName: item.PlayStationName });
        } else {
          // A session extended (or its duration increased) is no longer expired,
          // so it can alert again if it reaches a new expiry time.
          activeAlarmKeys.current.delete(key);
        }
      }

      const newAlarms = candidates.filter((item) => {
        if (activeAlarmKeys.current.has(item.key)) return false;
        activeAlarmKeys.current.add(item.key);
        return true;
      });

      setAlarms((previous) => {
        const stillExpired = previous.filter((item) =>
          expiredKeys.has(item.key),
        );
        const existing = new Set(stillExpired.map((item) => item.key));
        const additions = newAlarms.filter((item) => !existing.has(item.key));

        if (
          stillExpired.length === previous.length &&
          additions.length === 0
        ) {
          return previous;
        }

        return [...stillExpired, ...additions];
      });
    };

    checkExpiredSessions();

    const timer = window.setInterval(checkExpiredSessions, 1000);

    return () => window.clearInterval(timer);
  }, [playstations]);

  const stopAlarm = (key: string) => {
    setAlarms((previous) => previous.filter((item) => item.key !== key));
  };

  if (!alarms.length) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="max-h-[100dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-red-500 bg-zinc-950 p-4 shadow-2xl sm:p-6">
        <div className="mb-4 text-center">
          <div className="mb-2 text-5xl sm:mb-3 sm:text-6xl">🔔</div>
          <h2 className="text-2xl font-bold text-red-500 sm:text-3xl">
            TIME UP!
          </h2>
          <p className="mt-2 text-sm text-gray-300 sm:text-base">
            The reserved gaming time has expired.
          </p>
        </div>

        <div className="mb-4 space-y-2">
          {alarms.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-lg bg-zinc-900 p-3"
            >
              <span className="min-w-0 break-words font-semibold text-white">
                {item.consoleName}
              </span>
              <button
                type="button"
                onClick={() => stopAlarm(item.key)}
                className="min-h-11 shrink-0 rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-700"
              >
                DISMISS
              </button>
            </div>
          ))}
        </div>

        <p className="mt-3 text-center text-xs text-gray-500">
          Dismissing this message does not end the session.
        </p>
      </div>
    </div>
  );
};

export default SessionAlarm;

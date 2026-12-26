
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
    (state: RootState) => state.playstation.playstations
  );

  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const activeAlarmKeys = useRef<Set<string>>(new Set());
  const scheduledExpiries = useRef<Map<number, number>>(new Map());

  // Native Android notifications: schedule once, update when expiry changes,
  // and remove notifications belonging to sessions that have ended.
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
          item.ActiveDurationMinutes != null
      );

      const activeNotificationIds = new Set(
        activeSessions.map(getSessionNotificationId)
      );

      await removeStaleSessionNotifications(activeNotificationIds);

      if (cancelled) return;

      for (const item of activeSessions) {
        if (cancelled) return;

        const id = getSessionNotificationId(item);
        const expiry = getSessionExpiry(item);

        if (!Number.isFinite(expiry)) continue;

        // Do not reschedule unchanged sessions on every Redux refresh.
        if (scheduledExpiries.current.get(id) === expiry) continue;

        await scheduleSessionNotification(item);

        if (!cancelled) {
          scheduledExpiries.current.set(id, expiry);
        }
      }

      // Forget sessions that are no longer active.
      for (const id of scheduledExpiries.current.keys()) {
        if (!activeNotificationIds.has(id)) {
          scheduledExpiries.current.delete(id);
        }
      }
    };

    void syncNotifications().catch(error => {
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
        item.ActiveDurationMinutes != null
    );

    const currentSessionKeys = new Set(
      activeSessions.map(item =>
        String(item.ActiveSessionID ?? `${item.PlayStationID}-${item.StartTime}`)
      )
    );

    activeAlarmKeys.current.forEach(key => {
      if (!currentSessionKeys.has(key)) {
        activeAlarmKeys.current.delete(key);
      }
    });

    const checkExpiredSessions = () => {
      const now = Date.now();

      const expired = activeSessions.filter(item => {
        const expiry = getSessionExpiry(item);
        return Number.isFinite(expiry) && now >= expiry;
      });

      const newAlarms = expired
        .map(item => ({
          key: String(
            item.ActiveSessionID ?? `${item.PlayStationID}-${item.StartTime}`
          ),
          consoleName: item.PlayStationName,
        }))
        .filter(item => {
          if (activeAlarmKeys.current.has(item.key)) return false;

          activeAlarmKeys.current.add(item.key);
          return true;
        });

      if (newAlarms.length) {
        setAlarms(previous => {
          const existing = new Set(previous.map(item => item.key));

          return [
            ...previous,
            ...newAlarms.filter(item => !existing.has(item.key)),
          ];
        });
      }
    };

    checkExpiredSessions();

    const timer = window.setInterval(checkExpiredSessions, 1000);

    return () => window.clearInterval(timer);
  }, [playstations]);

  const stopAlarm = (key: string) => {
    setAlarms(previous =>
      previous.filter(item => item.key !== key)
    );
  };

  if (!alarms.length) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-md rounded-2xl border border-red-500 bg-zinc-950 p-6 shadow-2xl">
        <div className="mb-4 text-center">
          <div className="mb-3 text-6xl">🔔</div>

          <h2 className="text-3xl font-bold text-red-500">
            TIME UP!
          </h2>

          <p className="mt-2 text-gray-300">
            The reserved gaming time has expired.
          </p>
        </div>

        <div className="mb-5 space-y-2">
          {alarms.map(item => (
            <div
              key={item.key}
              className="flex items-center justify-between rounded-lg bg-zinc-900 p-3"
            >
              <span className="font-semibold text-white">
                {item.consoleName}
              </span>

              <button
                onClick={() => stopAlarm(item.key)}
                className="rounded bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-700"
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

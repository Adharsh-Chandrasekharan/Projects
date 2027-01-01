
package com.grindxgaming.psmanager;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileOutputStream;

import com.getcapacitor.JSArray;
import java.util.HashSet;
import java.util.Set;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;

import android.net.Uri;


@CapacitorPlugin(name = "SessionAlert")
public class SessionAlertPlugin extends Plugin {

    static final String CHANNEL_ID = "session_alerts";
    static final String ONGOING_CHANNEL_ID = "session_active";
    static final String PREFS = "grindx_session_alerts";

    /**
     * Android 8+ ignores per-notification sound/vibration settings and uses the
     * channel instead. Both channels are silent because SessionAlertReceiver
     * plays the chosen alert sound and vibration pattern itself (avoiding any
     * duplicated system sound, including while the app is closed or locked).
     */
    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager = (NotificationManager) context.getSystemService(
            Context.NOTIFICATION_SERVICE
        );

        if (manager == null) return;

        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel alertChannel = new NotificationChannel(
                CHANNEL_ID,
                "Session time-up alerts",
                NotificationManager.IMPORTANCE_HIGH
            );

            alertChannel.setDescription(
                "Alarm when a console session's booked time ends"
            );
            alertChannel.setSound(null, null);
            alertChannel.enableVibration(false);
            alertChannel.setShowBadge(true);
            manager.createNotificationChannel(alertChannel);
        }

        if (manager.getNotificationChannel(ONGOING_CHANNEL_ID) == null) {
            NotificationChannel ongoingChannel = new NotificationChannel(
                ONGOING_CHANNEL_ID,
                "Active session countdown",
                NotificationManager.IMPORTANCE_LOW
            );

            ongoingChannel.setDescription(
                "Ongoing countdown for active console sessions"
            );
            ongoingChannel.setSound(null, null);
            ongoingChannel.enableVibration(false);
            ongoingChannel.setShowBadge(false);
            manager.createNotificationChannel(ongoingChannel);
        }
    }

    private android.content.SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", prefs().getBoolean("enabled", true));
        result.put("soundName", prefs().getString("soundName", ""));
        call.resolve(result);
    }

    @PluginMethod
    public void saveSettings(PluginCall call) {
        Boolean enabledValue = call.getBoolean("enabled");
        boolean enabled = enabledValue == null || enabledValue;

        String soundName = call.getString("soundName", "");
        String soundBase64 = call.getString("soundBase64");

        android.content.SharedPreferences.Editor editor =
            prefs().edit().putBoolean("enabled", enabled);

        try {
            if (soundBase64 != null && !soundBase64.isEmpty()) {
                byte[] audio = Base64.decode(soundBase64, Base64.DEFAULT);

                if (audio.length > 10 * 1024 * 1024) {
                    call.reject("Audio file must be 10 MB or smaller.");
                    return;
                }

                File file = new File(getContext().getFilesDir(), "session-alert-audio");
                try (FileOutputStream output = new FileOutputStream(file)) {
                    output.write(audio);
                }

                editor.putString("soundName", soundName);
                editor.putBoolean("hasCustomSound", true);
            } else if (soundName.isEmpty()) {
                editor.remove("soundName");
                editor.putBoolean("hasCustomSound", false);

                File file = new File(getContext().getFilesDir(), "session-alert-audio");
                if (file.exists()) file.delete();
            }

            editor.apply();

            JSObject result = new JSObject();
            result.put("enabled", enabled);
            result.put("soundName", prefs().getString("soundName", ""));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not save notification sound.", error);
        }
    }

    private void showOngoingNotification(
        int id,
        long expiry,
        String body,
        int consoleId) {
    try {
        Context context = getContext();
        ensureChannels(context);
        Notification.Builder builder;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(context, ONGOING_CHANNEL_ID);
        } else {
            builder = new Notification.Builder(context);
        }

        String consoleName = body;
        int separator = body.indexOf(':');

        if (separator > 0) {
            consoleName = body.substring(0, separator).trim();
        }

        builder
            .setSmallIcon(context.getApplicationInfo().icon)
            .setContentTitle(consoleName)
            .setContentText("Session in progress")
            .setWhen(expiry)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setContentIntent(createConsolePendingIntent(id, consoleId))
            .setAutoCancel(false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            builder.setChronometerCountDown(true);
        }

        NotificationManager manager =
            (NotificationManager) context.getSystemService(
                Context.NOTIFICATION_SERVICE
            );

        manager.notify(id, builder.build());

    } catch (Exception error) {
        android.util.Log.e(
            "SessionAlert",
            "Could not show ongoing session notification",
            error
        );
    }
}

    @PluginMethod
    public void schedule(PluginCall call) {
        Integer idValue = call.getInt("id");
        Long expiryValue = call.getLong("expiry");

        if (idValue == null || expiryValue == null) {
            call.reject("Notification ID and expiry are required.");
            return;
        }

        int id = idValue;
        long expiry = expiryValue;

        ensureChannels(getContext());

        Integer consoleIdValue = call.getInt("consoleId");
        Integer durationValue = call.getInt("durationMinutes");

        int consoleId = consoleIdValue == null ? -1 : consoleIdValue;
        int durationMinutes = durationValue == null ? 0 : durationValue;

        String consoleName = call.getString("consoleName", "Console");

        String expiryKey = "expiry_" + id;
        String deliveredKey = "delivered_" + id;

        long previousExpiry = prefs().getLong(expiryKey, -1L);
        boolean delivered = prefs().getBoolean(deliveredKey, false);

        if (previousExpiry == expiry && delivered) {
            call.resolve();
            return;
        }

        Intent intent = new Intent(getContext(), SessionAlertReceiver.class);
        intent.putExtra("id", id);
        intent.putExtra("expiry", expiry);
        intent.putExtra("title", call.getString("title", "GRINDxGAMING — Session Time Up!"));
        intent.putExtra("body", call.getString("body", "Booked gaming time has ended."));
        intent.putExtra("consoleId", consoleId);
        intent.putExtra("consoleName", consoleName);
        intent.putExtra("durationMinutes", durationMinutes);

        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            getContext(),
            id,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        AlarmManager alarmManager =
            (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);

        long deliveryTime = Math.max(expiry, System.currentTimeMillis() + 1500L);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                !alarmManager.canScheduleExactAlarms()) {
                alarmManager.setAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    deliveryTime,
                    pendingIntent
                );
            } else {
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    deliveryTime,
                    pendingIntent
                );
            }

            prefs().edit()
            .putLong(expiryKey, expiry)
            .putBoolean(deliveredKey, false)
            .apply();

        // Show a live countdown while the session is active.
        // The expiry receiver will replace this notification with the time-up alert.
        if (expiry > System.currentTimeMillis()) {
            showOngoingNotification(
                id,
                expiry,
                call.getString("body", ""),
                consoleId
            );
        }

        call.resolve();
        } catch (Exception error) {
            call.reject("Could not schedule session alert.", error);
        }

        
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        Integer id = call.getInt("id");
        if (id == null) {
            call.reject("Notification ID is required.");
            return;
        }

        cancelAlarm(id);
        call.resolve();
    }

    private void cancelAlarm(int id) {
        Intent intent = new Intent(getContext(), SessionAlertReceiver.class);

        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            getContext(),
            id,
            intent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );

        if (pendingIntent != null) {
            AlarmManager manager =
                (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            manager.cancel(pendingIntent);
            pendingIntent.cancel();
        }

        android.app.NotificationManager manager =
            (android.app.NotificationManager)
                getContext().getSystemService(Context.NOTIFICATION_SERVICE);

        manager.cancel(id);

        prefs().edit()
            .remove("expiry_" + id)
            .remove("delivered_" + id)
            .apply();
    }

    @PluginMethod
public void cancelStale(PluginCall call) {
    JSArray activeIds = call.getArray("activeIds");

    if (activeIds == null) {
        call.reject("Active notification IDs are required.");
        return;
    }

    try {
        Set<Integer> active = new HashSet<>();

        for (int i = 0; i < activeIds.length(); i++) {
            active.add(activeIds.getInt(i));
        }

        Set<Integer> stale = new HashSet<>();

        for (String key : prefs().getAll().keySet()) {
            if (key.startsWith("expiry_")) {
                int id = Integer.parseInt(key.substring(7));

                if (!active.contains(id)) {
                    stale.add(id);
                }
            }
        }

        for (Integer id : stale) {
            cancelAlarm(id);
        }

        call.resolve();
    } catch (Exception error) {
        call.reject("Could not remove stale session alerts.", error);
    }
}

    private PendingIntent createConsolePendingIntent(int notificationId, int consoleId) {
        Intent launchIntent = new Intent(getContext(), MainActivity.class);

        launchIntent.setAction("com.grindxgaming.psmanager.OPEN_CONSOLE");
        launchIntent.setData(Uri.parse("grindxgaming://console/" + consoleId));
        launchIntent.putExtra("openConsoleId", consoleId);
        launchIntent.setFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_NEW_TASK
        );

        return PendingIntent.getActivity(
            getContext(),
            notificationId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}

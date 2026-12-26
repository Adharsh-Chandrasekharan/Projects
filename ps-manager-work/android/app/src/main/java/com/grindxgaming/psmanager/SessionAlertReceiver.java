
package com.grindxgaming.psmanager;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import java.io.File;
import java.util.concurrent.atomic.AtomicBoolean;

public class SessionAlertReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        int id = intent.getIntExtra("id", -1);
        long expiry = intent.getLongExtra("expiry", -1L);

        if (id < 0) return;

        android.content.SharedPreferences prefs =
            context.getSharedPreferences(
                SessionAlertPlugin.PREFS,
                Context.MODE_PRIVATE
            );

        String expiryKey = "expiry_" + id;
        String deliveredKey = "delivered_" + id;

        if (prefs.getLong(expiryKey, -1L) != expiry ||
            prefs.getBoolean(deliveredKey, false)) {
            return;
        }

        // Prevent duplicate alerts for this session.
        prefs.edit().putBoolean(deliveredKey, true).apply();

        showNotification(context, intent, id);

        if (!prefs.getBoolean("enabled", true)) return;

        vibrate(context);

        // Keep the broadcast alive until audio playback completes.
        final PendingResult pendingResult = goAsync();

        playAlertSound(context, prefs, pendingResult);
    }

    private void showNotification(
        Context context,
        Intent intent,
        int id
    ) {
        try {
            Notification.Builder builder;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                builder = new Notification.Builder(
                    context,
                    SessionAlertPlugin.CHANNEL_ID
                );
            } else {
                builder = new Notification.Builder(context);
            }

            builder
                .setSmallIcon(context.getApplicationInfo().icon)
                .setContentTitle(intent.getStringExtra("title"))
                .setContentText(intent.getStringExtra("body"))
                .setAutoCancel(true)
                .setPriority(Notification.PRIORITY_DEFAULT);

            NotificationManager manager =
                (NotificationManager) context.getSystemService(
                    Context.NOTIFICATION_SERVICE
                );

            manager.notify(id, builder.build());

        } catch (Exception ignored) {
        }
    }

    private void vibrate(Context context) {
        try {
            Vibrator vibrator;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager manager =
                    (VibratorManager) context.getSystemService(
                        Context.VIBRATOR_MANAGER_SERVICE
                    );

                vibrator = manager.getDefaultVibrator();
            } else {
                vibrator = (Vibrator) context.getSystemService(
                    Context.VIBRATOR_SERVICE
                );
            }

            if (vibrator == null || !vibrator.hasVibrator()) return;

            long[] pattern = {0, 500, 250, 500, 250, 700};

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(
                    VibrationEffect.createWaveform(pattern, -1)
                );
            } else {
                vibrator.vibrate(pattern, -1);
            }

        } catch (Exception ignored) {
        }
    }

    private void playAlertSound(
        Context context,
        android.content.SharedPreferences prefs,
        PendingResult pendingResult
    ) {
        AudioManager audioManager =
            (AudioManager) context.getSystemService(
                Context.AUDIO_SERVICE
            );

        PowerManager.WakeLock wakeLock = null;
        MediaPlayer player = null;

        Handler handler = new Handler(Looper.getMainLooper());
        AtomicBoolean finished = new AtomicBoolean(false);

        final PowerManager.WakeLock[] lock = new PowerManager.WakeLock[1];
        final MediaPlayer[] media = new MediaPlayer[1];

        Runnable finish = () -> {
            if (!finished.compareAndSet(false, true)) return;

            try {
                if (media[0] != null) {
                    if (media[0].isPlaying()) media[0].stop();
                    media[0].release();
                    media[0] = null;
                }
            } catch (Exception ignored) {
            }

            try {
                if (lock[0] != null && lock[0].isHeld()) {
                    lock[0].release();
                }
            } catch (Exception ignored) {
            }

            pendingResult.finish();
        };

        // Safety timeout: never keep the receiver alive indefinitely.
        handler.postDelayed(finish, 4 * 60 * 1000L);

        try {
            int notificationVolume =
                audioManager.getStreamVolume(
                    AudioManager.STREAM_NOTIFICATION
                );

            int notificationMax =
                audioManager.getStreamMaxVolume(
                    AudioManager.STREAM_NOTIFICATION
                );

            int mediaVolume =
                audioManager.getStreamVolume(
                    AudioManager.STREAM_MUSIC
                );

            int mediaMax =
                audioManager.getStreamMaxVolume(
                    AudioManager.STREAM_MUSIC
                );

            float notificationLevel = notificationMax > 0
                ? (float) notificationVolume / notificationMax : 0f;

            float mediaLevel = mediaMax > 0
                ? (float) mediaVolume / mediaMax : 0f;

            int selectedStream = mediaLevel > notificationLevel
                ? AudioManager.STREAM_MUSIC
                : AudioManager.STREAM_NOTIFICATION;

            if (audioManager.getStreamVolume(selectedStream) == 0) {
                handler.removeCallbacks(finish);
                finish.run();
                return;
            }

            Uri audioUri;

            boolean customSound =
                prefs.getBoolean("hasCustomSound", false);

            File customFile = new File(
                context.getFilesDir(),
                "session-alert-audio"
            );

            if (customSound && customFile.exists()) {
                audioUri = Uri.fromFile(customFile);
            } else {
                audioUri =
                    android.media.RingtoneManager.getDefaultUri(
                        android.media.RingtoneManager.TYPE_NOTIFICATION
                    );
            }

            if (audioUri == null) {
                handler.removeCallbacks(finish);
                finish.run();
                return;
            }

            PowerManager powerManager =
                (PowerManager) context.getSystemService(
                    Context.POWER_SERVICE
                );

            wakeLock = powerManager.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "GRINDxGAMING:SessionAlert"
            );

            lock[0] = wakeLock;
            wakeLock.acquire(4 * 60 * 1000L);

            player = new MediaPlayer();
            media[0] = player;

            player.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setLegacyStreamType(selectedStream)
                    .build()
            );

            player.setDataSource(context, audioUri);

            player.setOnCompletionListener(mp -> {
                handler.removeCallbacks(finish);
                finish.run();
            });

            player.setOnErrorListener((mp, what, extra) -> {
                handler.removeCallbacks(finish);
                finish.run();
                return true;
            });

            player.setOnPreparedListener(mp -> {
                if (!finished.get()) {
                    try {
                        mp.start();
                    } catch (Exception error) {
                        handler.removeCallbacks(finish);
                        finish.run();
                    }
                }
            });

            player.prepareAsync();

        } catch (Exception error) {
            handler.removeCallbacks(finish);
            finish.run();
        }
    }
}

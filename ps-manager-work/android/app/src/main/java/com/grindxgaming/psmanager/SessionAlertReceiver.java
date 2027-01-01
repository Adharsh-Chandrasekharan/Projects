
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

import android.app.PendingIntent;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;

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

        speakSessionAlert(context, prefs, pendingResult, intent);
    }

    private void showNotification(
        Context context,
        Intent intent,
        int id
    ) {
        try {
            SessionAlertPlugin.ensureChannels(context);
            Notification.Builder builder;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                builder = new Notification.Builder(
                    context,
                    SessionAlertPlugin.CHANNEL_ID
                );
            } else {
                builder = new Notification.Builder(context);
            }

            String title = intent.getStringExtra("title");
            String body = intent.getStringExtra("body");

            builder
                .setSmallIcon(context.getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_ALARM)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setAutoCancel(true)
                .setPriority(Notification.PRIORITY_HIGH);

            NotificationManager manager =
                (NotificationManager) context.getSystemService(
                    Context.NOTIFICATION_SERVICE
                );
            int consoleId = intent.getIntExtra("consoleId", -1);

            if (consoleId > 0) {
                Intent launchIntent = new Intent(context, MainActivity.class);
                launchIntent.setAction("com.grindxgaming.psmanager.OPEN_CONSOLE");
                launchIntent.setData(Uri.parse("grindxgaming://console/" + consoleId));
                launchIntent.putExtra("openConsoleId", consoleId);
                launchIntent.setFlags(
                    Intent.FLAG_ACTIVITY_CLEAR_TOP |
                    Intent.FLAG_ACTIVITY_SINGLE_TOP |
                    Intent.FLAG_ACTIVITY_NEW_TASK
                );

                PendingIntent contentIntent = PendingIntent.getActivity(
                    context,
                    id,
                    launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                builder.setContentIntent(contentIntent);
            }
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

    private String formatDuration(int totalMinutes) {
        if (totalMinutes <= 0) return "";

        int hours = totalMinutes / 60;
        int minutes = totalMinutes % 60;

        StringBuilder result = new StringBuilder();

        if (hours > 0) {
            result.append(hours)
                .append(hours == 1 ? " hour" : " hours");
        }

        if (minutes > 0) {
            if (result.length() > 0) result.append(" ");

            result.append(minutes)
                .append(minutes == 1 ? " minute" : " minutes");
        }

        return result.toString();
    }

    private void speakSessionAlert(
        Context context,
        android.content.SharedPreferences prefs,
        PendingResult pendingResult,
        Intent intent
    ) {
        String consoleName = intent.getStringExtra("consoleName");

        if (consoleName == null || consoleName.trim().isEmpty()) {
            consoleName = "your console";
        }

        int durationMinutes = intent.getIntExtra("durationMinutes", 0);
        String durationText = formatDuration(durationMinutes);

        String message = durationText.isEmpty()
            ? "Your session has completed on " + consoleName
            : durationText + " completed on " + consoleName;

        AudioManager audioManager =
            (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);

        int notificationVolume =
            audioManager.getStreamVolume(AudioManager.STREAM_NOTIFICATION);
        int notificationMax =
            audioManager.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION);

        int mediaVolume =
            audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
        int mediaMax =
            audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);

        float notificationLevel = notificationMax > 0
            ? (float) notificationVolume / notificationMax : 0f;

        float mediaLevel = mediaMax > 0
            ? (float) mediaVolume / mediaMax : 0f;

        int selectedStream = mediaLevel > notificationLevel
            ? AudioManager.STREAM_MUSIC
            : AudioManager.STREAM_NOTIFICATION;

        Handler handler = new Handler(Looper.getMainLooper());

        AtomicBoolean finished = new AtomicBoolean(false);
        AtomicBoolean fallbackStarted = new AtomicBoolean(false);

        final TextToSpeech[] speech = new TextToSpeech[1];

        final PowerManager.WakeLock[] wakeLock = new PowerManager.WakeLock[1];

        try {
            PowerManager powerManager =
                (PowerManager) context.getSystemService(Context.POWER_SERVICE);

            wakeLock[0] = powerManager.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "GRINDxGAMING:SessionSpeech"
            );

            wakeLock[0].acquire(4 * 60 * 1000L);
        } catch (Exception ignored) {
        }

        Runnable finish = () -> {
            if (!finished.compareAndSet(false, true)) return;

            try {
                if (speech[0] != null) {
                    speech[0].stop();
                    speech[0].shutdown();
                    speech[0] = null;
                }
            } catch (Exception ignored) {
            }

            try {
                if (wakeLock[0] != null && wakeLock[0].isHeld()) {
                    wakeLock[0].release();
                }
            } catch (Exception ignored) {
            }

            pendingResult.finish();
        };

        Runnable fallback = () -> {
            if (finished.get() ||
                !fallbackStarted.compareAndSet(false, true)) return;

            handler.removeCallbacks(finish);

            try {
                if (speech[0] != null) {
                    speech[0].shutdown();
                    speech[0] = null;
                }

            try {
                if (wakeLock[0] != null && wakeLock[0].isHeld()) {
                    wakeLock[0].release();
                }
            } catch (Exception ignored) {
            }

                playAlertSound(context, prefs, pendingResult);

            } catch (Exception error) {
                finish.run();
            }
        };

        handler.postDelayed(finish, 4 * 60 * 1000L);

        try {
            speech[0] = new TextToSpeech(
                context,
                status -> {
                    if (finished.get() || fallbackStarted.get()) return;

                    if (status != TextToSpeech.SUCCESS) {
                        fallback.run();
                        return;
                    }

                    try {
                        speech[0].setLanguage(Locale.getDefault());

                        speech[0].setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setLegacyStreamType(selectedStream)
                                .build()
                        );

                        speech[0].setSpeechRate(1.0f);

                        speech[0].setOnUtteranceProgressListener(
                            new UtteranceProgressListener() {
                                @Override
                                public void onStart(String utteranceId) {
                                }

                                @Override
                                public void onDone(String utteranceId) {
                                    if (!fallbackStarted.get()) {
                                        handler.removeCallbacks(finish);
                                        finish.run();
                                    }
                                }

                                @Override
                                public void onError(String utteranceId) {
                                    fallback.run();
                                }
                            }
                        );

                        int result = speech[0].speak(
                            message,
                            TextToSpeech.QUEUE_FLUSH,
                            null,
                            "grindx-session-expiry"
                        );

                        if (result == TextToSpeech.ERROR) {
                            fallback.run();
                        }

                    } catch (Exception error) {
                        fallback.run();
                    }
                }
            );

        } catch (Exception error) {
            fallback.run();
        }
    }
}

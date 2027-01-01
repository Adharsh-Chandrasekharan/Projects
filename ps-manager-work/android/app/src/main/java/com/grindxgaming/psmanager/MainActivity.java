
package com.grindxgaming.psmanager;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {

        // Register the custom Capacitor plugin before the bridge starts.
        registerPlugin(SessionAlertPlugin.class);

        // Dedicated silent channels; the receiver plays sound/vibration itself.
        SessionAlertPlugin.ensureChannels(this);

        // Create the existing default channel silently on fresh installs.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);

            if (manager.getNotificationChannel("default") == null) {
                NotificationChannel channel = new NotificationChannel(
                    "default",
                    "Default",
                    NotificationManager.IMPORTANCE_DEFAULT
                );

                channel.setSound(null, null);
                channel.enableVibration(false);
                manager.createNotificationChannel(channel);
            }
        }

        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}

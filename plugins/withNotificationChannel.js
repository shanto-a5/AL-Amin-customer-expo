const { withAndroidManifest, withMainApplication } = require('@expo/config-plugins');

function withNotificationChannel(config) {
  // 1. Add meta-data to AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    if (!modConfig.modResults.manifest.$) {
      modConfig.modResults.manifest.$ = {};
    }
    if (!modConfig.modResults.manifest.$['xmlns:tools']) {
      modConfig.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    const mainApplication = modConfig.modResults.manifest.application?.[0];
    if (mainApplication) {
      if (!mainApplication['meta-data']) {
        mainApplication['meta-data'] = [];
      }
      const channelMeta = mainApplication['meta-data'].find(
        (m) => m.$?.['android:name'] === 'com.google.firebase.messaging.default_notification_channel_id'
      );
      if (channelMeta) {
        channelMeta.$['android:value'] = 'allpay_default_channel';
        channelMeta.$['tools:replace'] = 'android:value';
      } else {
        mainApplication['meta-data'].push({
          $: {
            'android:name': 'com.google.firebase.messaging.default_notification_channel_id',
            'android:value': 'allpay_default_channel',
            'tools:replace': 'android:value',
          },
        });
      }
    }
    return modConfig;
  });

  // 2. Add native channel creation to MainApplication.kt
  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;

    // Ensure required imports exist in MainApplication.kt
    const imports = [
      'import android.app.NotificationChannel',
      'import android.app.NotificationManager',
      'import android.os.Build',
    ];
    for (const imp of imports) {
      if (!contents.includes(imp)) {
        contents = contents.replace(/(package\s+[\w.]+)/, `$1\n${imp}`);
      }
    }

    if (!contents.includes('allpay_default_channel')) {
      const channelCreationCode = `
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val notificationManager = getSystemService(NotificationManager::class.java)
      val channel = NotificationChannel(
        "allpay_default_channel",
        "AllPay BD Alerts",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "AllPay BD alerts, transactions, and receipts"
        enableLights(true)
        enableVibration(true)
      }
      notificationManager?.createNotificationChannel(channel)
    }
`;
      if (contents.includes('super.onCreate()')) {
        contents = contents.replace(
          'super.onCreate()',
          'super.onCreate()\n' + channelCreationCode
        );
      }
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return config;
}

module.exports = withNotificationChannel;

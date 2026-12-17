import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vusani.app',
  appName: 'Vusani',
  webDir: 'dist',
  backgroundColor: '#0F5F2F',
  server: {
    androidScheme: 'https',
    cleartext: true,
    allowNavigation: ['*'],
  },
  android: {
    allowMixedContent: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2500,
      launchAutoHide: true,
      backgroundColor: '#0F5F2F',
      showSpinner: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_launcher',
      iconColor: '#0F5F2F',
      sound: 'default',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;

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
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: '#0F5F2F',
      showSpinner: false,
    },
  },
};

export default config;

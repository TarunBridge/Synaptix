import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'za.co.synaptix.app',
  appName: 'Synaptix',
  webDir: 'dist',

  // Serve over https://localhost inside the WebView so WebCrypto, WebAuthn and
  // the motion APIs all sit in a secure context — several of them refuse to run
  // otherwise. Do not change this to a file:// scheme.
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
  },

  android: {
    // Health data must never be captured by the OS task-switcher screenshot.
    // Pair this with FLAG_SECURE in MainActivity (see BUILD.md step 6).
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },

  ios: {
    contentInset: 'always',
    limitsNavigationsToAppBoundDomains: true,
  },

  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#05070c',
      overlaysWebView: false,
    },
    SplashScreen: {
      // White while the new neuron/synaptic mark is designed. The native
      // splash and the web splash must agree or the launch flashes.
      backgroundColor: '#FFFFFF',
      androidSplashResourceName: 'splash',
      showSpinner: false,
      launchAutoHide: true,
    },
  },
}

export default config

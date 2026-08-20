import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'za.co.synaptix.app',
  appName: 'SYNAPTIX',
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
  },
}

export default config

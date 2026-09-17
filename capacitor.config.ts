import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'za.co.synaptix.app',
  appName: 'Synaptix',
  webDir: 'dist',

  // Serve over https://localhost inside the WebView.
  //
  // This is NOT a website. It is an installed Android app; the scheme only
  // controls the internal origin the WebView uses to load the bundled files
  // from assets/public. Nothing is fetched over the network to render the UI,
  // and the app works with no connection beyond what Supabase calls need.
  //
  // It matters because WebCrypto, the motion sensors and WebAuthn all refuse
  // to run outside a "secure context", and file:// is not one. Do not change
  // this to file://.
  server: {
    androidScheme: 'https',
  },

  android: {
    // Health data must never be captured by the OS task-switcher screenshot.
    // Pair this with FLAG_SECURE in MainActivity (see BUILD.md step 6).
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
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

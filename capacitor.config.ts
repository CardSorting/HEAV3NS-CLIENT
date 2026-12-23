/**
 * Capacitor 7 Hybrid Mobile Packaging Configuration (`capacitor.config.ts`).
 *
 * Packages `web/dist` (~73 MB embedded core: WebGL2 engine, WASM combat/physics core,
 * UI/HUD, audio, and Wish reveal videos — well under Apple 200 MB & Google Play 200 MB limits)
 * into native iOS (StoreKit 2) and Android (Google Play Billing v7) app shells while
 * heavy 3D stage/hero GLBs stream on-demand from Cloudflare R2 `PUBLIC_ASSETS`.
 */
export interface CapacitorMobileConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server: {
    androidScheme: "https";
    iosScheme: "capacitor";
    allowNavigation: string[];
  };
  ios: {
    contentInset: "never";
    allowsLinkPreview: boolean;
    scrollEnabled: boolean;
    preferredContentMode: "mobile";
    backgroundColor: string;
  };
  android: {
    allowMixedContent: boolean;
    captureInput: boolean;
    webContentsDebuggingEnabled: boolean;
    backgroundColor: string;
  };
  plugins: {
    SplashScreen: {
      launchAutoHide: boolean;
      launchShowDuration: number;
      backgroundColor: string;
      showSpinner: boolean;
    };
    StatusBar: {
      overlaysWebView: boolean;
      style: "DARK";
    };
  };
}

const config: CapacitorMobileConfig = {
  appId: "com.heav3ns.app",
  appName: "HEAV3NS",
  webDir: "web/dist",
  server: {
    androidScheme: "https",
    iosScheme: "capacitor",
    allowNavigation: [
      "play.onjoysword.top",
      "*.onjoysword.top",
      "api.heav3ns.com",
      "*.heav3ns.com",
    ],
  },
  ios: {
    contentInset: "never",
    allowsLinkPreview: false,
    scrollEnabled: false,
    preferredContentMode: "mobile",
    backgroundColor: "#0d1320",
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: "#0d1320",
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 600,
      backgroundColor: "#0d1320",
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: true,
      style: "DARK",
    },
  },
};

export default config;

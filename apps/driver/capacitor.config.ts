import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.akshit_thapliyal.kitnidoor',
  appName: 'KitniDoor Driver',
  webDir: 'dist',
  // Only the automatic test talks to a server without HTTPS, inside its own computer.
  server: { cleartext: process.env.KITNIDOOR_TEST_BUILD === '1' },
  plugins: {
    // Android itself sends the requests. It goes on while the web view is asleep, and needs no CORS.
    CapacitorHttp: { enabled: true },
  },
};

export default config;

import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { _android as android, expect, test } from '@playwright/test';
import { LATITUDE, prepareWorkspace } from '../workspace.ts';

const APP = 'io.github.akshit_thapliyal.kitnidoor';
const ORIGIN = 'http://localhost:3000';
const METRES_PER_DEGREE = 96_175.1;
const LOCKED_S = 180;
const OFFLINE_S = 60;

const adb = (...args: string[]) => execFileSync('adb', args, { encoding: 'utf8' });

/** The emulator's GPS. A real phone's own chip and battery rules need a real phone. */
function bus() {
  let metres = 0;
  let speed = 0;
  const show = () => {
    adb('emu', 'geo', 'fix', String(78.0 + metres / METRES_PER_DEGREE), String(LATITUDE));
  };
  show();
  const timer = setInterval(() => {
    metres += speed;
    show();
  }, 1000);
  return {
    drive: (metresPerSecond: number) => {
      speed = metresPerSecond;
    },
    metres: () => metres,
    stop: () => clearInterval(timer),
  };
}

test('a locked phone keeps sharing, and sends what it recorded without signal', async ({
  request,
}) => {
  const { slug, lineId, send } = await prepareWorkspace(request, {
    origin: ORIGIN,
    stops: [
      ['Gate', 78.0],
      ['Hostel', 78.0 + 2000 / METRES_PER_DEGREE],
      ['Library', 78.06],
    ],
  });
  const readBus = async () => {
    const { trips } = (await send('GET', `/api/rider/${slug}/routes/${lineId}/live`)) as {
      trips: { id: string; distanceM: number | null; position: { ageS: number } | null }[];
    };
    return trips[0];
  };
  const { code } = (await send('POST', `/api/orgs/${slug}/devices/code`)) as { code: string };

  const [phone] = await android.devices();
  if (!phone) throw new Error('No Android device is connected');
  for (const permission of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS'])
    adb('shell', 'pm', 'grant', APP, `android.permission.${permission}`);
  const gps = bus();
  adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`);
  const page = await (await phone.webView({ pkg: APP })).page();

  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Link phone' }).click();
  await page.getByRole('button', { name: 'Start trip' }).click();
  await expect(page.getByRole('heading', { name: 'Sharing location' })).toBeVisible({
    timeout: 60_000,
  });
  await phone.screenshot({ path: 'test-results/sharing.png' });

  // 1. Locked, and driving at 10 m/s.
  adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
  gps.drive(10);
  let oldestS = 0;
  const readWakefulness = () => adb('shell', 'dumpsys', 'power').match(/mWakefulness=\w+/)?.[0];
  let awake = readWakefulness();
  console.log(`After the lock key: ${awake}.`);
  for (let second = 0; second < LOCKED_S; second += 5) {
    await sleep(5000);
    const ageS = (await readBus())?.position?.ageS ?? Infinity;
    oldestS = Math.max(oldestS, ageS);
    const wakefulness = readWakefulness();
    if (wakefulness !== awake || ageS > 20) {
      const uptime = adb('shell', 'cat', '/proc/uptime').split(' ')[0];
      const app = adb('shell', 'pidof', APP, '||', 'echo', 'not running').trim();
      console.log(
        `${second + 5} s: ${wakefulness}, last point ${ageS} s ago, up ${uptime} s, app ${app}`,
      );
    }
    awake = wakefulness;
  }
  const locked = await readBus();
  console.log(`Locked for ${LOCKED_S} s (${awake}). Largest gap: ${oldestS.toFixed(1)} s.`);
  expect(awake).not.toBe('mWakefulness=Awake');
  expect(oldestS).toBeLessThan(60);
  expect(Math.abs((locked?.distanceM ?? 0) - gps.metres())).toBeLessThan(150);

  // 2. Without signal. It passes the second stop early on and then waits, so that the time of
  // passing is right only if the points from this time arrive.
  while (gps.metres() < 1950) await sleep(500);
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
  const passedAt = Date.now() + 5000;
  await sleep(15_000);
  gps.drive(0);
  await sleep((OFFLINE_S - 15) * 1000);
  expect((await readBus())?.position?.ageS).toBeGreaterThan(OFFLINE_S - 20);
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable');
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('shell', 'wm', 'dismiss-keyguard');
  await expect
    .poll(async () => (await readBus())?.position?.ageS, { timeout: 60_000 })
    .toBeLessThan(15);
  const tripId = locked?.id ?? '';
  const readPassing = async () => {
    const trip = (await send('GET', `/api/orgs/${slug}/trips/${tripId}`)) as {
      stops: { arrivedAt: string | null }[];
    };
    return Math.abs(Date.parse(trip.stops[1]?.arrivedAt ?? '') - passedAt) / 1000;
  };
  const errorS = await readPassing();
  console.log(`The stop passed without signal is off by ${errorS.toFixed(1)} s.`);
  expect(errorS).toBeLessThan(12);

  // 3. After the end, the phone must be silent.
  await page.getByRole('button', { name: 'End trip' }).click();
  await page.getByRole('button', { name: 'End trip' }).click();
  await expect(page.getByText('Your location is not shared any more')).toBeVisible({
    timeout: 30_000,
  });
  await sleep(3000);
  expect(adb('shell', 'dumpsys', 'activity', 'services', APP)).not.toContain('isForeground=true');
  gps.stop();
});

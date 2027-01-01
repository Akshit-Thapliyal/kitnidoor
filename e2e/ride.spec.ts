import { projectionAt } from '@kitnidoor/map';
import {
  costsFor,
  Network,
  randomFrom,
  RoadIndex,
  rideAlong,
  Router,
  type Fix,
} from '@kitnidoor/routing';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const { toMetres, toLngLat } = projectionAt(78.04, 30.33);

const net = new Network(gunzipSync(readFileSync('apps/web/public/map/roads.kdr')));
const [index, costs] = [new RoadIndex(net), costsFor(net, 'car')];
const around = (lng: number, lat: number) => index.around(toMetres(lng, lat), () => true);

/** What a phone would measure between the bus station and the Clock Tower. SIMULATED. */
function measured(): Fix[] {
  const path = new Router(net).find(costs, around(77.998, 30.288), around(78.0419, 30.3246));
  if (!path) throw new Error('No way');
  return rideAlong(net, costs, path, { everyS: 5, errorM: 10 }, randomFrom(2)).fixes;
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // A phone whose GPS this test controls. Real GPS would need a real bus.
  await page.addInitScript(() => {
    const listeners: PositionCallback[] = [];
    const geolocation = {
      watchPosition: (listener: PositionCallback) => listeners.push(listener),
      clearWatch: () => listeners.splice(0),
    };
    Object.defineProperty(navigator, 'geolocation', { value: geolocation, configurable: true });
    Object.assign(window, {
      gps: (longitude: number, latitude: number, accuracy: number, timestamp: number) => {
        const coords = { longitude, latitude, accuracy } as GeolocationCoordinates;
        for (const listener of listeners) listener({ coords, timestamp } as GeolocationPosition);
      },
    });
  });
});

test('records a ride, survives a reload, shares it and deletes it again', async ({ page }) => {
  // The ride lies in the past half hour, so that its end is not in the future.
  const fixes = measured();
  const startMs = Date.now() - 45 * 60_000;
  await page.clock.setSystemTime(startMs);
  await page.goto('/dehradun/ride');
  await page.getByRole('radio', { name: 'Vikram' }).check({ force: true });
  await page.getByRole('textbox').fill('5');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByText('Waiting for the first position')).toBeVisible();

  const drive = async (part: Fix[]) => {
    const readings = part.map(({ at, accuracyM, timeS }) => ({
      place: toLngLat(...at),
      accuracyM,
      atMs: startMs + timeS * 1000,
    }));
    for (const { place, accuracyM, atMs } of readings) {
      await page.evaluate(
        ([lng, lat, accuracy, time]) =>
          (window as unknown as { gps: (...args: number[]) => void }).gps(
            lng ?? 0,
            lat ?? 0,
            accuracy ?? 0,
            time ?? 0,
          ),
        [...place, accuracyM, atMs],
      );
    }
  };
  const half = Math.floor(fixes.length / 2);
  await drive(fixes.slice(0, half));
  await expect(page.getByText('Recording', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Recording', { exact: true })).toBeVisible();
  await drive(fixes.slice(half));

  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Your ride' })).toBeVisible();
  await expect(page.getByRole('definition').first()).toHaveText(/^6\.[5-9] km$/);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);

  const sent = page.waitForRequest('**/api/city/rides');
  await page.getByRole('button', { name: 'Share this ride' }).click();
  // Only cleaned places leave the phone: all of them lie on a road. What the phone measured is
  // about 10 m beside it.
  const body = (await sent).postDataJSON() as { points: [number, number, number][] };
  const awayM = body.points.map(([lng, lat]) => around(lng, lat)[0]?.awayM ?? Infinity);
  expect(Math.max(...awayM)).toBeLessThan(1.5);
  expect(Object.keys(body).sort()).toEqual(['kind', 'line', 'points', 'startedAt', 'waitS']);
  await expect(page.getByRole('heading', { name: 'Thank you!' })).toBeVisible();

  await page.getByRole('button', { name: 'Record another ride' }).click();
  await expect(page.getByRole('heading', { name: 'Your shared rides (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete this ride' }).click();
  await expect(page.getByRole('heading', { name: /Your shared rides/ })).toBeHidden();
});

test('a simulated ride says so, and can never be shared', async ({ page }) => {
  await page.goto('/dehradun/ride');
  await page.getByRole('button', { name: 'Try a simulated ride' }).click();
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();
  await expect(page.getByRole('definition').first()).toHaveText(/[1-9]\d* (m|km)|\d\.\d km/);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('It cannot be shared.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share this ride' })).toBeHidden();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible();
});

test('says so when the phone does not share its location', async ({ page }) => {
  await page.addInitScript(() => {
    const geolocation = {
      watchPosition: (_: PositionCallback, fail: PositionErrorCallback) => {
        setTimeout(() => fail({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError), 50);
        return 1;
      },
      clearWatch: () => undefined,
    };
    Object.defineProperty(navigator, 'geolocation', { value: geolocation, configurable: true });
  });
  await page.goto('/dehradun/ride');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByRole('status').filter({ hasText: /location/i })).toBeVisible();
});

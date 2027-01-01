import { expect, test } from 'vitest';
import example from './example-network.json';
import roads from './roads-version.json';

// Traffic is stored by the number of a road, so it is ignored when the roads were built anew.
test('the invented example belongs to the present roads (npm run city:example)', () => {
  expect(example.traffic.roadsVersion).toBe(roads.version);
});

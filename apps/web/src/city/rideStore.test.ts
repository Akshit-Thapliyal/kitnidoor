import { beforeEach, describe, expect, it } from 'vitest';
import {
  fewEnough,
  loadRecording,
  loadShared,
  saveRecording,
  type Recording,
} from './rideStore.ts';

const ride: Recording = {
  kind: 'vikram',
  line: '5',
  startedAt: '2027-01-01T04:00:00.000Z',
  waitS: 300,
  fixes: [{ at: [10, 20], timeS: 5, accuracyM: 8 }],
  isOver: false,
  isSimulated: false,
};
beforeEach(() => localStorage.clear());

describe('a ride on this phone', () => {
  it('is still there after a reload, until it is removed', () => {
    saveRecording(ride);
    expect(loadRecording()).toEqual(ride);
    saveRecording(null);
    expect(loadRecording()).toBeNull();
  });
  it('is not taken from broken storage', () => {
    localStorage.setItem('kitnidoor.ride', '{"kind":"rocket"');
    localStorage.setItem('kitnidoor.shared-rides', '[{"id":1}]');
    expect(loadRecording()).toBeNull();
    expect(loadShared()).toEqual([]);
  });
});

it('thins a very long ride evenly, and keeps its ends', () => {
  const numbers = Array.from({ length: 5000 }, (_, index) => index);
  const few = fewEnough(numbers, 100);
  expect(few).toHaveLength(100);
  expect([few[0], few.at(-1)]).toEqual([0, 4999]);
  expect(fewEnough([1, 2], 100)).toEqual([1, 2]);
});

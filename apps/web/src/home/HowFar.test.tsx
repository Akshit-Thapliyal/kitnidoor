import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { askRoads } from '../city/askRoads.ts';
import { openApp } from '../testing.tsx';

vi.mock('../city/askRoads.ts', () => ({ askRoads: vi.fn() }));
const visitor = { user: null, orgs: [] };
const open = () => openApp('/', { 'GET /api/auth/me': { body: visitor } });

it('answers with the way of the router, and turns around when both places are the same', async () => {
  const way = {
    line: [
      [0, 0],
      [1, 1],
    ],
    lengthM: 7400,
    seconds: 1140,
    steps: [],
  };
  vi.mocked(askRoads).mockResolvedValue([way] as never);
  open();
  expect(await screen.findByText('7.4 km')).toBeTruthy();
  expect(screen.getAllByText('19 min')).toHaveLength(3);
  const [from, to] = [screen.getByLabelText('From'), screen.getByLabelText('To')] as [
    HTMLSelectElement,
    HTMLSelectElement,
  ];
  const [start, goal] = [from.value, to.value];
  fireEvent.change(to, { target: { value: start } });
  expect([from.value, to.value]).toEqual([goal, start]);
});

it('says so when the roads cannot be loaded, and offers to try again', async () => {
  vi.mocked(askRoads).mockRejectedValue(new Error('offline'));
  open();
  expect(
    await screen.findByText('The roads could not be loaded.', undefined, { timeout: 4000 }),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

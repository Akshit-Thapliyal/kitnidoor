import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import results from '../../../../tools/evaluate/results.json';
import { openApp } from '../testing.tsx';

it('shows the measured numbers, also to people who cannot see the chart', async () => {
  openApp('/accuracy', { 'GET /api/auth/me': { body: { user: null, orgs: [] } } });
  await screen.findByRole('heading', { name: 'How accurate are the times?' });
  const error = Math.round(results.methods.D.all);
  expect(screen.getByText(new RegExp(`came ${error} seconds earlier or later`))).toBeTruthy();
  expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/0 trips: \d+ seconds/);
  expect(screen.getByRole('link', { name: /ODbL/ })).toBeTruthy();
  expect(screen.getAllByRole('row')).toHaveLength(6);
});

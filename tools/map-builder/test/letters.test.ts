import { expect, it } from 'vitest';
import { plainLetters } from '../src/letters.ts';

it('takes marks from Latin letters only', () => {
  expect(plainLetters('Rājpur, Dehrādūn')).toBe('Rajpur, Dehradun');
  expect(plainLetters('राजपुर रोड')).toBe('राजपुर रोड');
});

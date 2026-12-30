import { createHash, randomBytes, randomInt } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('base64url');

/** Tokens are 256 random bits, so a fast hash is enough. Slow hashing is for guessable passwords. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Without letters and digits that look alike, such as O and 0. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Short enough to type. Safe only because it lives for minutes and guesses are limited. */
export const newCode = () =>
  Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

/** Undoes what people do when typing a code: small letters, spaces and dashes. */
export const readCode = (typed: string) => typed.toUpperCase().replaceAll(/[^A-Z0-9]/g, '');

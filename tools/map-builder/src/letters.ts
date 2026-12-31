/**
 * Some names in the source have the marks of scholars, such as "Rājpur". Nobody writes or types
 * them. Letters of other alphabets keep their marks, because there they are part of the word.
 */
export const plainLetters = (name: string): string =>
  name.replace(/\p{Script=Latin}\p{M}*/gu, (letter) =>
    letter.normalize('NFD').replace(/\p{M}/gu, ''),
  );

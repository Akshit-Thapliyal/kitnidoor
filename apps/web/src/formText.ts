/** Reads a text field from a submitted form. */
export function formText(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value : '';
}

export const readAccount = (form: HTMLFormElement) => ({
  name: formText(form, 'name'),
  email: formText(form, 'email'),
  password: formText(form, 'password'),
});

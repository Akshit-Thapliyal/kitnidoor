/** What this phone got in exchange for the code. The token stays valid until an owner unlinks it. */
export interface Link {
  slug: string;
  token: string;
}

const KEY = 'kitnidoor.link';

/**
 * Kept in the app's private storage, which is left out of device backups (see the manifest). Not in
 * the system keystore, because the location plugin needs a readable copy anyway (docs/security.md).
 */
export function readLink(): Link | null {
  try {
    const { slug, token } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Link>;
    return slug && token ? { slug, token } : null;
  } catch {
    return null;
  }
}

export function saveLink(link: Link | null): void {
  if (link) localStorage.setItem(KEY, JSON.stringify(link));
  else localStorage.removeItem(KEY);
}

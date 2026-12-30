import type { OrgKind, Role } from '@kitnidoor/shared';
import type { MessageKey } from './i18n/en.ts';

/** Outside schools, the "parent" role is shown as "rider". */
export const roleName = (role: Role, kind: OrgKind = 'school'): MessageKey =>
  role === 'parent' && kind !== 'school' ? 'role.rider' : `role.${role}`;

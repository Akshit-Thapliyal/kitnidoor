import { z } from 'zod';

export const ROLES = ['owner', 'dispatcher', 'driver', 'parent', 'viewer'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const orgKindSchema = z.enum(['school', 'other']);
export type OrgKind = z.infer<typeof orgKindSchema>;
export const visibilitySchema = z.enum(['public', 'private']);

const name = z.string().trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.');
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254));
export const MIN_PASSWORD_LENGTH = 10;
const newPassword = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`)
  .max(200, 'Use at most 200 characters.');
const token = z.string().min(1).max(100);

export const newOrgSchema = z.strictObject({ orgName: name, kind: orgKindSchema });
export type NewOrg = z.infer<typeof newOrgSchema>;

export const newUserSchema = z.strictObject({ name, email, password: newPassword });
export type NewUser = z.infer<typeof newUserSchema>;

export const signupSchema = newUserSchema.extend(newOrgSchema.shape);
export type Signup = z.infer<typeof signupSchema>;

export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(200) });
export type Login = z.infer<typeof loginSchema>;

export const orgSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  kind: orgKindSchema,
  visibility: visibilitySchema,
});
export type OrgSummary = z.infer<typeof orgSummarySchema>;

export const orgMembershipSchema = orgSummarySchema.extend({ role: roleSchema });
export type OrgMembership = z.infer<typeof orgMembershipSchema>;

export const meSchema = z.object({
  user: z.object({ id: z.uuid(), name: z.string(), email: z.string() }).nullable(),
  orgs: z.array(orgMembershipSchema),
});
export type Me = z.infer<typeof meSchema>;

export const orgUpdateSchema = z
  .strictObject({ name, visibility: visibilitySchema })
  .partial()
  .refine((update) => Object.keys(update).length > 0, 'Nothing to change.');
export type OrgUpdate = z.infer<typeof orgUpdateSchema>;

export const memberSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
});
export type Member = z.infer<typeof memberSchema>;
export const memberPageSchema = z.object({ members: z.array(memberSchema), hasMore: z.boolean() });
export type MemberPage = z.infer<typeof memberPageSchema>;

export const roleChangeSchema = z.strictObject({ role: roleSchema });

export const lineIdsSchema = z.array(z.uuid()).max(50);
export const newInviteSchema = z.strictObject({
  role: roleSchema,
  /** The routes a parent will see. Only for parents. */
  lineIds: lineIdsSchema.default([]),
});
export type NewInvite = z.input<typeof newInviteSchema>;

export const routeAccessSchema = z.strictObject({ lineIds: lineIdsSchema });

/** The token is shown once. Only its hash is stored. */
export const newLinkSchema = z.object({ token: z.string(), expiresAt: z.iso.datetime() });
export type NewLink = z.infer<typeof newLinkSchema>;

export const linkTokenSchema = z.strictObject({ token });
export const linkInfoSchema = z.discriminatedUnion('purpose', [
  z.object({ purpose: z.literal('invite'), orgName: z.string(), role: roleSchema }),
  z.object({ purpose: z.literal('reset') }),
]);
export type LinkInfo = z.infer<typeof linkInfoSchema>;

/** A signed-in person joins with the token alone. Anyone else creates an account as well. */
export const acceptInviteSchema = z.strictObject({ token, account: newUserSchema.optional() });
export type AcceptInvite = z.infer<typeof acceptInviteSchema>;
export const resetPasswordSchema = z.strictObject({ token, password: newPassword });

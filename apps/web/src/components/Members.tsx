import { ROLES, type Member, type OrgKind, type Role } from '@kitnidoor/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { changeRole, createResetLink, fetchMembers, inviteMember, removeMember } from '../api.ts';
import { en } from '../i18n/en.ts';
import { roleName } from '../roles.ts';
import { CopyLink } from './CopyLink.tsx';
import { ParentRoutes, RoutePicker } from './ParentRoutes.tsx';
import { ActionError, Loading, LoadError } from './QueryState.tsx';

const label = (role: Role, kind: OrgKind) => en[roleName(role, kind)];
const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

interface RolePickerProps {
  label: string;
  value: Role;
  kind: OrgKind;
  disabled?: boolean;
  onChange: (role: Role) => void;
}

function RolePicker({ label: name, value, kind, disabled, onChange }: RolePickerProps) {
  return (
    <select
      aria-label={name}
      value={value}
      disabled={disabled}
      onChange={({ target }) => isRole(target.value) && onChange(target.value)}
    >
      {ROLES.map((role) => (
        <option key={role} value={role}>
          {label(role, kind)}
        </option>
      ))}
    </select>
  );
}

export function Members({ slug, kind }: { slug: string; kind: OrgKind }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['members', slug, page],
    queryFn: () => fetchMembers(slug, page),
  });
  return (
    <section>
      <h2>People</h2>
      <Invite slug={slug} kind={kind} />
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && (
        <ul className="members">
          {query.data.members.map((member) => (
            <MemberRow key={member.userId} slug={slug} kind={kind} member={member} />
          ))}
        </ul>
      )}
      {(page > 1 || query.data?.hasMore) && (
        <div className="actions">
          <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button type="button" disabled={!query.data?.hasMore} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  );
}

function Invite({ slug, kind }: { slug: string; kind: OrgKind }) {
  const [role, setRole] = useState<Role>('driver');
  const [lineIds, setLineIds] = useState<string[]>([]);
  const isParent = role === 'parent';
  const invite = useMutation({
    mutationFn: () => inviteMember(slug, role, isParent ? lineIds : []),
  });
  return (
    <div className="invite">
      <div className="actions">
        <RolePicker
          label="Role for the invite"
          value={role}
          kind={kind}
          onChange={(next) => {
            setRole(next);
            // An older link on screen would be for the previous role.
            invite.reset();
          }}
        />
      </div>
      {isParent && (
        <RoutePicker
          slug={slug}
          label="Routes they can see"
          selected={lineIds}
          onChange={(next) => {
            setLineIds(next);
            invite.reset();
          }}
        />
      )}
      <div className="actions">
        <button
          type="button"
          disabled={invite.isPending || (isParent && lineIds.length === 0)}
          onClick={() => invite.mutate()}
        >
          Create invite link
        </button>
      </div>
      <ActionError error={invite.error} />
      {invite.data && (
        <>
          <p>
            Send this link to one {label(role, kind).toLowerCase()}. It works once, for 7 days, and
            is not shown again.
          </p>
          <CopyLink
            key={invite.data.token}
            address={`${window.location.origin}/join#${invite.data.token}`}
            label="Invite link"
          />
        </>
      )}
    </div>
  );
}

function MemberRow({ slug, kind, member }: { slug: string; kind: OrgKind; member: Member }) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [showRoutes, setShowRoutes] = useState(false);
  // Also refreshes "me", because an owner may have changed their own role.
  const refresh = () =>
    Promise.all(
      [['members', slug], ['workspace', slug], ['me']].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  const change = useMutation({
    mutationFn: (role: Role) => changeRole(slug, member.userId, role),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => removeMember(slug, member.userId),
    onSuccess: refresh,
  });
  const reset = useMutation({ mutationFn: () => createResetLink(slug, member.userId) });
  const isBusy = change.isPending || remove.isPending || reset.isPending;

  return (
    <li>
      <div>
        <strong>{member.name}</strong>
        <p className="muted">{member.email}</p>
      </div>
      <div className="actions">
        <RolePicker
          label={`Role of ${member.name}`}
          value={member.role}
          kind={kind}
          disabled={isBusy}
          onChange={(role) => change.mutate(role)}
        />
        {member.role === 'parent' && (
          <button
            type="button"
            aria-expanded={showRoutes}
            onClick={() => setShowRoutes(!showRoutes)}
          >
            Routes
          </button>
        )}
        <button type="button" disabled={isBusy} onClick={() => reset.mutate()}>
          Reset password
        </button>
        {confirming ? (
          <>
            <button
              type="button"
              className="danger"
              disabled={isBusy}
              onClick={() => remove.mutate()}
            >
              Yes, remove {member.name}
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" disabled={isBusy} onClick={() => setConfirming(true)}>
            Remove
          </button>
        )}
      </div>
      {showRoutes && member.role === 'parent' && (
        <ParentRoutes slug={slug} userId={member.userId} name={member.name} />
      )}
      <ActionError error={change.error ?? remove.error ?? reset.error} />
      {reset.data && (
        <>
          <p>Send this link to {member.name} only. It works once, for 24 hours.</p>
          <CopyLink
            key={reset.data.token}
            address={`${window.location.origin}/reset#${reset.data.token}`}
            label="Password reset link"
          />
        </>
      )}
    </li>
  );
}

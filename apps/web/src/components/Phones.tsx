import type { Device } from '@kitnidoor/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchDevices, revokeDevice } from '../api.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { useNow } from '../useNow.ts';
import { ActionError, Loading, LoadError } from './QueryState.tsx';

/** Phones with the driver app. An owner can cut off a lost one. */
export function Phones({ slug }: { slug: string }) {
  const query = useQuery({ queryKey: ['devices', slug], queryFn: () => fetchDevices(slug) });
  return (
    <section>
      <h2>Drivers’ phones</h2>
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.devices.length === 0 && (
        <p className="muted">
          No phone uses the driver app yet. A driver gets a code for it on their Drive page.
        </p>
      )}
      {query.data && query.data.devices.length > 0 && (
        <ul className="members">
          {query.data.devices.map((device) => (
            <PhoneRow key={device.id} slug={slug} device={device} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PhoneRow({ slug, device }: { slug: string; device: Device }) {
  const { t } = useI18n();
  const now = useNow();
  const client = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => revokeDevice(slug, device.id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['devices', slug] }),
  });
  const { driver, label, lastSeenAt } = device;
  const seen = lastSeenAt
    ? `used ${formatAgo(Math.max(0, now - Date.parse(lastSeenAt)) / 1000, t)}`
    : 'not used yet';
  return (
    <li>
      <div className="part-heading">
        <span>
          <strong>{driver}</strong>
          <br />
          <span className="muted">
            {label}, {seen}
          </span>
        </span>
        <button
          type="button"
          className="danger"
          disabled={revoke.isPending}
          aria-label={`Unlink the phone of ${driver}`}
          onClick={() => {
            if (window.confirm(`Unlink the phone of ${driver}? It stops working at once.`)) {
              revoke.mutate();
            }
          }}
        >
          Unlink
        </button>
      </div>
      <ActionError error={revoke.error} />
    </li>
  );
}

import { findRouteProblem, measureLine } from '@kitnidoor/eta';
import {
  MAX_LINE_POINTS,
  MAX_STOPS,
  ROUTE_COLORS,
  type Coordinates,
  type RouteDraft,
  type RouteVersion,
} from '@kitnidoor/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { deleteDraft, publishRoute } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { ActionError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { Panel } from '../stage/Panel.tsx';
import { isOnMap } from '../stage/stage.ts';
import { Departures } from './Departures.tsx';
import { EditorMap } from './EditorMap.tsx';
import { parseLatLng, roundCoordinates, suggestTimes, useDraft } from './draft.ts';
import { followRoads } from './roads.ts';
import { StopRows } from './StopRows.tsx';
import { useAutosave } from './useAutosave.ts';

/** What a click on the map adds. */
export type Tool = 'line' | 'stops';

const draftOf = (version: RouteVersion): RouteDraft => {
  const { name, code, color, path, stops, departures } = version;
  return { name, code, color, path, stops, departures };
};

export function RouteEditor({ slug, version }: { slug: string; version: RouteVersion }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const { draft, edit, undo, canUndo } = useDraft(draftOf(version));
  const [tool, setTool] = useState<Tool>(version.path.length < 2 ? 'line' : 'stops');
  const [fit, setFit] = useState<Coordinates[]>(() => [
    ...version.path,
    ...version.stops.map(({ location }) => location),
  ]);
  const saving = useAutosave(slug, version.id, draft);
  const { path, stops, departures } = draft;
  const lengthM = useMemo(() => measureLine(path).lengthM, [path]);
  const problem = useMemo(
    () => findRouteProblem({ path, stops, departures }),
    [path, stops, departures],
  );

  const leave = async () => {
    saving.markDone();
    await client.invalidateQueries({ queryKey: ['routes', slug] });
    await client.invalidateQueries({ queryKey: ['rider', slug] });
    client.removeQueries({ queryKey: ['version', slug, version.id] });
    void navigate(`/w/${slug}?view=routes`);
  };
  const publish = useMutation({
    mutationFn: async () => {
      await saving.saveNow();
      await publishRoute(slug, version.id);
    },
    onSuccess: leave,
  });
  const discard = useMutation({
    mutationFn: () => deleteDraft(slug, version.id),
    onSuccess: leave,
  });
  const roads = useMutation({
    mutationFn: () => followRoads(stops.length >= 2 ? stops.map((stop) => stop.location) : path),
    onSuccess: (found) => {
      edit({ path: found });
      setFit(found);
    },
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof HTMLInputElement;
      if (!isTyping && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  const add = (at: Coordinates) => {
    const location = roundCoordinates(at);
    if (tool === 'line') {
      if (path.length < MAX_LINE_POINTS) edit({ path: [...path, location] });
    } else if (stops.length < MAX_STOPS) {
      const stop = { name: `Stop ${stops.length + 1}`, location, plannedOffsetS: null };
      edit({ stops: [...stops, stop] });
    }
  };
  const move = (moved: Tool, index: number, to: Coordinates) => {
    const location = roundCoordinates(to);
    if (moved === 'line') {
      edit({ path: path.map((point, other) => (other === index ? location : point)) });
    } else {
      edit({
        stops: stops.map((stop, other) => (other === index ? { ...stop, location } : stop)),
      });
    }
  };
  const suggested = suggestTimes(draft);

  return (
    <Panel
      title={draft.name || 'New route'}
      sign={<RouteBadge code={draft.code || '–'} color={draft.color} />}
      back={{ to: `/w/${slug}?view=routes`, label: 'All routes' }}
    >
      <EditorMap draft={draft} tool={tool} fit={fit} onAdd={add} onMove={move} />
      <div className="editor">
        <section className="editor-part">
          <div className="name-fields">
            <label>
              Code
              <input
                value={draft.code}
                maxLength={6}
                onChange={({ target }) => edit({ code: target.value }, 'code')}
              />
            </label>
            <label>
              Route name
              <input
                value={draft.name}
                maxLength={80}
                onChange={({ target }) => edit({ name: target.value }, 'name')}
              />
            </label>
          </div>
          <fieldset className="swatches">
            <legend>Colour</legend>
            {[...new Set([...ROUTE_COLORS, version.color])].map((color, index) => (
              <label key={color} className="swatch" style={{ backgroundColor: color }}>
                <input
                  type="radio"
                  name="color"
                  aria-label={`Colour ${index + 1}`}
                  checked={draft.color === color}
                  onChange={() => edit({ color })}
                />
                <Icon name="check" />
              </label>
            ))}
          </fieldset>
        </section>

        <section className="editor-part">
          <div className="part-heading">
            <h2>Draw on the map</h2>
            <button type="button" disabled={!canUndo} onClick={undo}>
              <Icon name="undo" />
              Undo
            </button>
          </div>
          <fieldset className="segments">
            <legend className="visually-hidden">Clicking the map adds</legend>
            {(['line', 'stops'] as const).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name="tool"
                  checked={tool === option}
                  onChange={() => setTool(option)}
                />
                <span>{option === 'line' ? 'Line' : 'Stops'}</span>
              </label>
            ))}
          </fieldset>
          <p className="muted">
            {tool === 'line'
              ? 'Click along the road the bus takes. Drag a point to move it.'
              : 'Click where the bus stops, in the order it visits them. Drag a stop to move it.'}
          </p>
          <PlaceForm tool={tool} onAdd={add} />
          <div className="actions">
            <button
              type="button"
              disabled={roads.isPending || (stops.length < 2 && path.length < 2)}
              onClick={() => roads.mutate()}
            >
              {roads.isPending ? 'Finding the road…' : 'Follow the roads'}
            </button>
            <button type="button" disabled={path.length === 0} onClick={() => edit({ path: [] })}>
              Clear line
            </button>
          </div>
          <p className="muted">
            Line: {(lengthM / 1000).toFixed(1)} km. “Follow the roads” draws the quickest way
            through your stops, or through the line if there are no stops. Our own router works it
            out in this browser. Check the result:{' '}
            <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">
              roads in OpenStreetMap can be wrong
            </a>
            .
          </p>
          {roads.isError && (
            <p className="notice notice-error" role="alert">
              No road was found through these places. Draw the line on the map instead.
            </p>
          )}
        </section>

        <section className="editor-part">
          <div className="part-heading">
            <h2>Stops</h2>
            <button
              type="button"
              disabled={!suggested}
              onClick={() => suggested && edit({ stops: suggested })}
            >
              Suggest times
            </button>
          </div>
          {stops.length === 0 ? (
            <p className="muted">No stops yet. Choose “Stops” above and click the map.</p>
          ) : (
            <StopRows
              stops={stops}
              problemIndex={problem?.stopIndex}
              onChange={(next, tag) => edit({ stops: next }, tag)}
            />
          )}
          <p className="muted">
            Times are minutes after leaving the first stop. Suggested times assume 18 km/h, so check
            them.
          </p>
        </section>

        <section className="editor-part">
          <h2>Departures</h2>
          <Departures departures={departures} onChange={(next) => edit({ departures: next })} />
        </section>

        <section className="editor-part">
          <DiscardButton isPending={discard.isPending} onDiscard={() => discard.mutate()} />
          <ActionError error={discard.error} />
        </section>

        <div className="publish-bar">
          <p role="status" className={problem ? 'todo' : 'ready'}>
            {saving.problem ?? problem?.message ?? 'Ready to publish.'}
          </p>
          <ActionError error={saving.error ?? publish.error} />
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={Boolean(problem ?? saving.problem) || publish.isPending}
              onClick={() => publish.mutate()}
            >
              {publish.isPending ? 'Publishing…' : 'Publish'}
            </button>
            {saving.error ? (
              <button type="button" onClick={() => void saving.saveNow().catch(() => undefined)}>
                Save again
              </button>
            ) : (
              <span className="muted">{saving.isSaved ? 'Draft saved' : 'Saving…'}</span>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

function PlaceForm({ tool, onAdd }: { tool: Tool; onAdd: (at: Coordinates) => void }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const at = parseLatLng(text);
    if (!at || !isOnMap(at)) {
      return setProblem(
        at
          ? 'This place is outside our map of Dehradun.'
          : 'Write two numbers, such as 30.3246, 78.0419.',
      );
    }
    setProblem(null);
    onAdd(at);
    setText('');
  };
  return (
    <form className="place-form" onSubmit={submit} noValidate>
      <label htmlFor="place">Or enter latitude, longitude</label>
      <div className="copy-link">
        <input
          id="place"
          value={text}
          placeholder="30.3246, 78.0419"
          autoComplete="off"
          aria-invalid={problem !== null}
          aria-describedby={problem ? 'place-error' : undefined}
          onChange={({ target }) => setText(target.value)}
        />
        <button type="submit">{tool === 'line' ? 'Add point' : 'Add stop'}</button>
      </div>
      {problem && (
        <p id="place-error" className="field-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

function DiscardButton({ isPending, onDiscard }: { isPending: boolean; onDiscard: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)}>
        Delete this draft
      </button>
    );
  }
  return (
    <div className="actions">
      <button type="button" className="danger" disabled={isPending} onClick={onDiscard}>
        Yes, delete the draft
      </button>
      <button type="button" onClick={() => setConfirming(false)}>
        Keep it
      </button>
    </div>
  );
}

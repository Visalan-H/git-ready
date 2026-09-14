import { useEffect, useRef, useState } from 'react';
import type { Commit, Edits } from '../lib/github';
import { applyZone, offsetOf, parseOffset, shiftIso } from '../lib/dates';

/**
 * The date-editing timeline (M3).
 *
 * Every commit is a marker on a horizontal time axis, placed by its author date. The
 * user drags a marker to change that date, box-selects a cluster to move many at once,
 * or re-tags a selection into a real offset with the +5:30 control. The contribution
 * graph buckets by author date, so this is the edit that actually moves the squares.
 *
 * A marker is placed by WALL-CLOCK time, not by its raw instant. GitHub files a commit
 * under the calendar day its author date reads in its own offset, so two commits at the
 * same instant but different offsets belong on different days. Wall-clock ms is the only
 * position that matches what the graph counts and what the user is reasoning about.
 */

/** The instant a marker sits at, read as the wall clock its own offset would show. */
function wallMsOf(iso: string): number {
    return Date.parse(iso) + offsetOf(iso) * 60_000;
}

const TRACK_HEIGHT = 160;
const LANES = 4; // stagger overlapping markers so near-simultaneous commits stay clickable

type Drag =
    | {
          kind: 'marker';
          startX: number;
          pxPerMin: number;
          // Snapshot the starting dates so a live shift is always relative to the grab
          // point, never compounding on top of the edits we ourselves just reported.
          starts: { sha: string; iso: string }[];
      }
    | { kind: 'box'; originX: number; currentX: number };

export function Timeline({
    commits,
    edits,
    onEditDate,
    disabled,
}: {
    commits: Commit[];
    edits: Edits;
    onEditDate: (sha: string, iso: string) => void;
    disabled: boolean;
}) {
    const trackRef = useRef<HTMLDivElement>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [offsetText, setOffsetText] = useState('');
    const [drag, setDrag] = useState<Drag | null>(null);

    // Latest values the window listeners need, without re-subscribing on every edit.
    const dragRef = useRef<Drag | null>(null);
    dragRef.current = drag;

    const iso = (commit: Commit) => edits[commit.sha]?.authorDate ?? commit.commit.author.date;

    // The axis spans the current min..max wall-clock. A little padding on each end keeps
    // the outermost markers off the edges so their labels are not clipped. On an empty
    // window these collapse to non-finite values, which is why the guard below returns
    // before any of them reach the DOM. It sits after every hook so the hook order is
    // stable across an empty-to-full transition.
    const walls = commits.map((c) => wallMsOf(iso(c)));
    let axisMin = Math.min(...walls);
    let axisMax = Math.max(...walls);
    if (axisMin === axisMax) {
        // Every commit on one instant: a real span would be zero, so pick a nominal day
        // to divide by instead of blowing up pixelsPerMinute.
        axisMin -= 12 * 60 * 60_000;
        axisMax += 12 * 60 * 60_000;
    } else {
        const pad = (axisMax - axisMin) * 0.05;
        axisMin -= pad;
        axisMax += pad;
    }
    const spanMs = axisMax - axisMin;

    /** Horizontal position of a wall-clock ms as a 0..1 fraction of the track width. */
    const fractionOf = (wall: number) => (wall - axisMin) / spanMs;

    const offsetMinutes = offsetText.trim() ? parseOffset(offsetText) : null;
    const offsetInvalid = offsetText.trim() !== '' && offsetMinutes === null;

    function clearSelection() {
        if (selected.size) setSelected(new Set());
    }

    function onMarkerDown(e: React.PointerEvent, sha: string) {
        if (disabled) return;
        e.stopPropagation(); // do not let the track start a box-select underneath us
        const track = trackRef.current;
        if (!track) return;

        const width = track.getBoundingClientRect().width;
        const pxPerMin = width / (spanMs / 60_000);

        // Dragging a selected marker moves the whole selection together; dragging an
        // unselected one moves just it, and leaves any existing selection alone.
        const moving = selected.has(sha) && selected.size > 0 ? [...selected] : [sha];
        const starts = moving.map((s) => {
            const commit = commits.find((c) => c.sha === s)!;
            return { sha: s, iso: iso(commit) };
        });

        setDrag({ kind: 'marker', startX: e.clientX, pxPerMin, starts });
    }

    function onTrackDown(e: React.PointerEvent) {
        if (disabled) return;
        const track = trackRef.current;
        if (!track) return;
        const x = e.clientX - track.getBoundingClientRect().left;
        setDrag({ kind: 'box', originX: x, currentX: x });
    }

    useEffect(() => {
        if (!drag) return;

        function onMove(e: PointerEvent) {
            const current = dragRef.current;
            const track = trackRef.current;
            if (!current || !track) return;

            if (current.kind === 'marker') {
                const deltaMin = (e.clientX - current.startX) / current.pxPerMin;
                for (const start of current.starts) {
                    onEditDate(start.sha, shiftIso(start.iso, deltaMin));
                }
            } else {
                const x = e.clientX - track.getBoundingClientRect().left;
                setDrag({ ...current, currentX: x });
            }
        }

        function onUp() {
            const current = dragRef.current;
            if (current?.kind === 'box') {
                const lo = Math.min(current.originX, current.currentX);
                const hi = Math.max(current.originX, current.currentX);
                // A rectangle wide enough to be a deliberate drag selects; a near-still
                // press is a plain click on empty track, which clears the selection.
                if (hi - lo < 4) {
                    clearSelection();
                } else {
                    const width = trackRef.current?.getBoundingClientRect().width ?? 1;
                    const hits = new Set<string>();
                    for (const c of commits) {
                        const px = fractionOf(wallMsOf(iso(c))) * width;
                        if (px >= lo && px <= hi) hits.add(c.sha);
                    }
                    setSelected(hits);
                }
            }
            setDrag(null);
        }

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drag?.kind]);

    if (!commits.length) {
        return <p className="text-gray-500">No commits to place.</p>;
    }

    function applyOffset() {
        if (disabled || offsetMinutes === null) return;
        // Re-tag either the selection or, when nothing is picked, the whole window. Same
        // instant, expressed in the chosen offset, which is the one-move IST fix.
        const targets = selected.size ? commits.filter((c) => selected.has(c.sha)) : commits;
        for (const c of targets) {
            onEditDate(c.sha, applyZone(iso(c), offsetMinutes));
        }
    }

    return (
        <div className={`flex flex-col gap-3 ${disabled ? 'opacity-50' : ''}`}>
            <div className="flex items-baseline justify-between">
                <h2 className="font-medium text-gray-900">Timeline</h2>
                <span className="text-sm text-gray-400">
                    Drag a commit to move its date. Drag across empty space to select a cluster.
                </span>
            </div>

            <div
                ref={trackRef}
                onPointerDown={onTrackDown}
                className="relative w-full rounded border border-gray-200 bg-gray-50 select-none"
                style={{ height: TRACK_HEIGHT }}
            >
                {/* Baseline the markers hang from. */}
                <div className="absolute inset-x-0 top-1/2 h-px bg-gray-200" />

                {commits.map((commit, i) => {
                    const current = iso(commit);
                    const wall = wallMsOf(current);
                    const left = `${fractionOf(wall) * 100}%`;
                    const changed = edits[commit.sha]?.authorDate !== undefined;
                    const isSelected = selected.has(commit.sha);
                    const short = commit.sha.slice(0, 7);
                    const label = new Date(wall).toISOString().slice(0, 16).replace('T', ' ');
                    const top = 16 + (i % LANES) * ((TRACK_HEIGHT - 48) / LANES);

                    return (
                        <div
                            key={commit.sha}
                            onPointerDown={(e) => onMarkerDown(e, commit.sha)}
                            className="group absolute flex -translate-x-1/2 flex-col items-center"
                            style={{ left, top, cursor: disabled ? 'default' : 'grab' }}
                        >
                            <span
                                className={`h-3 w-3 rounded-full border ${
                                    changed
                                        ? 'bg-amber-400 border-amber-700'
                                        : 'bg-white border-gray-400'
                                } ${isSelected ? 'ring-2 ring-gray-900 ring-offset-1' : ''}`}
                            />
                            <span
                                className={`mt-1 whitespace-nowrap font-mono text-xs ${
                                    changed ? 'text-amber-700' : 'text-gray-400'
                                }`}
                            >
                                {short}
                            </span>
                            {/* The date is quieter until hover so a dense cluster stays readable. */}
                            <span className="whitespace-nowrap font-mono text-xs text-gray-500 opacity-0 group-hover:opacity-100">
                                {label}
                            </span>
                        </div>
                    );
                })}

                {drag?.kind === 'box' && (
                    <div
                        className="absolute top-0 bottom-0 border border-gray-900/40 bg-gray-900/10"
                        style={{
                            left: Math.min(drag.originX, drag.currentX),
                            width: Math.abs(drag.currentX - drag.originX),
                        }}
                    />
                )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm text-gray-600" htmlFor="tz-offset">
                    Re-tag offset
                </label>
                <input
                    id="tz-offset"
                    type="text"
                    value={offsetText}
                    disabled={disabled}
                    placeholder="+5:30"
                    onChange={(e) => setOffsetText(e.target.value)}
                    className={`w-24 rounded border px-2 py-1 font-mono text-sm disabled:bg-gray-50 ${
                        offsetInvalid ? 'border-red-400' : 'border-gray-200'
                    }`}
                />
                <button
                    type="button"
                    onClick={applyOffset}
                    disabled={disabled || offsetMinutes === null}
                    className="rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                    Apply
                </button>
                <span className="text-sm text-gray-400">
                    Keeps the instant, rewrites the offset so the day and hour read right in that
                    zone. Applies to the {selected.size ? `${selected.size} selected` : 'whole window'}.
                </span>
            </div>
        </div>
    );
}

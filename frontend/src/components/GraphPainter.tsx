import { useMemo, useState } from 'react';
import { renderText } from '../lib/pixelFont';
import { YEARS, WEEKS, DAYS, yearContributions, bestPlacement } from '../lib/mockGraph';
import { Button } from './ui/button';
import { Input } from './ui/input';

// GitHub's contribution palette, level 0-4, light + dark.
const SHADES = [
    'bg-[#ebedf0] dark:bg-[#161b22]',
    'bg-[#9be9a8] dark:bg-[#0e4429]',
    'bg-[#40c463] dark:bg-[#006d32]',
    'bg-[#30a14e] dark:bg-[#26a641]',
    'bg-[#216e39] dark:bg-[#39d353]',
];
const COMMITS_PER_LEVEL = [0, 1, 4, 8, 14];

// Text -> 7-row bitmap, the 5-row glyphs centered vertically (rows 1..5).
function textPattern(text: string): boolean[][] {
    const bmp = renderText(text);
    const width = bmp[0]?.length ?? 0;
    const grid = Array.from({ length: DAYS }, () => Array<boolean>(width).fill(false));
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < width; c++) grid[r + 1][c] = bmp[r][c];
    }
    return grid;
}

export function GraphPainter() {
    const [text, setText] = useState('HIRE ME');
    const [intensity, setIntensity] = useState(4);
    const [year, setYear] = useState(2021);
    const [offset, setOffset] = useState(1);

    const pattern = useMemo(() => textPattern(text.trim() || ' '), [text]);
    const width = pattern[0]?.length ?? 0;
    const maxOffset = Math.max(0, WEEKS - width);
    const clampedOffset = Math.min(offset, maxOffset);

    const real = useMemo(() => yearContributions(year), [year]);

    // Conflicts: real commits that fall in the pattern's columns but not on a lit cell.
    const conflicts = useMemo(() => {
        let n = 0;
        for (let c = 0; c < width; c++) {
            for (let r = 0; r < DAYS; r++) {
                if (real[r][clampedOffset + c] > 0 && !pattern[r][c]) n++;
            }
        }
        return n;
    }, [real, pattern, clampedOffset, width]);

    const litCells = useMemo(() => pattern.flat().filter(Boolean).length, [pattern]);
    const totalCommits = litCells * COMMITS_PER_LEVEL[intensity];

    function findBest() {
        const best = bestPlacement(pattern);
        if (best) {
            setYear(best.year);
            setOffset(best.offset);
        }
    }

    // Precompute which cells are lit by the pattern for fast lookup during render.
    const litAt = (r: number, c: number) => {
        const pc = c - clampedOffset;
        return pc >= 0 && pc < width && pattern[r][pc];
    };
    const inPatternCols = (c: number) => c >= clampedOffset && c < clampedOffset + width;

    return (
        <div className="w-full max-w-5xl mx-auto flex flex-col gap-5 py-8 px-4">
            <div className="flex flex-col gap-1">
                <h1 className="font-display-heading text-2xl text-ink dark:text-on-primary">Paint your contribution graph</h1>
                <p className="text-sm text-ink-mute dark:text-on-dark-mute">
                    We read your real graph and drop the pattern where it&apos;s emptiest, so it doesn&apos;t collide with your commits.
                </p>
            </div>

            {/* Row 1: text + shade */}
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    value={text}
                    placeholder="HIRE ME"
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 w-52 text-sm font-mono uppercase"
                />
                <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-ink-faint dark:text-on-dark-faint mr-1">Shade</span>
                    {SHADES.map((shade, lvl) => (
                        <button
                            key={lvl}
                            type="button"
                            onClick={() => setIntensity(lvl)}
                            className={`h-5 w-5 rounded-[3px] ${shade} ${
                                intensity === lvl ? 'ring-2 ring-offset-1 ring-ink dark:ring-on-primary dark:ring-offset-primary-deep' : ''
                            } cursor-pointer`}
                        />
                    ))}
                </div>
                <Button variant="default" size="sm" onClick={findBest} className="h-9 ml-auto cursor-pointer">
                    Find best spot
                </Button>
            </div>

            {/* Row 2: year + position */}
            <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                    <span className="text-ink-mute dark:text-on-dark-mute">Year</span>
                    <select
                        value={year}
                        onChange={(e) => setYear(Number(e.target.value))}
                        className="h-8 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-deep px-2 text-xs font-mono cursor-pointer"
                    >
                        {YEARS.map((y) => (
                            <option key={y} value={y}>{y}</option>
                        ))}
                    </select>
                </label>
                <label className="flex items-center gap-2 text-sm flex-1 min-w-[200px]">
                    <span className="text-ink-mute dark:text-on-dark-mute whitespace-nowrap">Position</span>
                    <input
                        type="range"
                        min={0}
                        max={maxOffset}
                        value={clampedOffset}
                        onChange={(e) => setOffset(Number(e.target.value))}
                        className="flex-1 accent-teal-mid dark:accent-teal-bright cursor-pointer"
                    />
                    <span className="text-xs font-mono text-ink-faint dark:text-on-dark-faint tabular-nums">wk {clampedOffset + 1}</span>
                </label>
            </div>

            {/* The graph: real contributions with the pattern overlaid */}
            <div className="panel p-4 overflow-x-auto">
                <div className="flex gap-[3px] w-max">
                    {Array.from({ length: WEEKS }, (_, c) => (
                        <div key={c} className="flex flex-col gap-[3px]">
                            {Array.from({ length: DAYS }, (_, r) => {
                                const lit = litAt(r, c);
                                const realLvl = real[r][c];
                                const conflict = inPatternCols(c) && realLvl > 0 && !lit;
                                const shadeClass = lit
                                    ? SHADES[intensity]
                                    : SHADES[realLvl];
                                return (
                                    <div
                                        key={r}
                                        className={`h-3.5 w-3.5 rounded-[3px] ${shadeClass} ${
                                            lit ? '' : 'opacity-60'
                                        } ${conflict ? 'ring-1 ring-amber-500' : ''}`}
                                    />
                                );
                            })}
                        </div>
                    ))}
                </div>
            </div>

            {/* Legend + placement status */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-mute dark:text-on-dark-mute">
                <span className="flex items-center gap-1.5">
                    <span className={`h-3 w-3 rounded-[3px] ${SHADES[3]} opacity-60`} /> Your commits
                </span>
                <span className="flex items-center gap-1.5">
                    <span className={`h-3 w-3 rounded-[3px] ${SHADES[4]}`} /> New pattern
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-[3px] ring-1 ring-amber-500" /> Overlap
                </span>
                <span className="ml-auto">
                    {conflicts === 0 ? (
                        <span className="text-teal-mid dark:text-teal-bright font-medium">Clean fit — no overlap with your commits</span>
                    ) : (
                        <span className="text-amber-600 dark:text-amber-400 font-medium">{conflicts} of your commits overlap here</span>
                    )}
                </span>
            </div>

            {/* Footer: estimate + generate */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-hairline dark:border-hairline-dark">
                <span className="text-xs text-ink-faint dark:text-on-dark-faint">
                    ~{totalCommits.toLocaleString()} commits, dated across {year}
                </span>
                <Button variant="default" onClick={() => {}} disabled={litCells === 0} className="cursor-pointer">
                    Generate commits
                </Button>
            </div>
        </div>
    );
}

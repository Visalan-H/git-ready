// Stand-in for the user's real GitHub contribution calendar. In production this
// comes from a backend GraphQL query (user.contributionsCollection) using their
// OAuth token; here we generate plausible per-year data so the placement and
// "find best spot" logic can be exercised in the preview.
export const YEARS = [2021, 2022, 2023, 2024, 2025];
export const WEEKS = 53;
export const DAYS = 7;

function mulberry32(seed: number) {
    return () => {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const DENSITY: Record<number, number> = {
    2021: 0.04, // fresh account — nearly empty, the best canvas
    2022: 0.22,
    2023: 0.55, // busy year
    2024: 0.48, // busy, but with a quiet summer (weeks 27-40)
    2025: 0.34,
};

export function yearContributions(year: number): number[][] {
    const rnd = mulberry32((year * 2654435761) >>> 0);
    const density = DENSITY[year] ?? 0.3;
    const grid = Array.from({ length: DAYS }, () => Array<number>(WEEKS).fill(0));

    for (let c = 0; c < WEEKS; c++) {
        const quietSummer = year === 2024 && c >= 27 && c <= 40;
        for (let r = 0; r < DAYS; r++) {
            const weekend = r === 0 || r === 6;
            let p = density * (weekend ? 0.4 : 1);
            if (quietSummer) p *= 0.04;
            if (rnd() < p) {
                const x = rnd();
                grid[r][c] = x > 0.85 ? 4 : x > 0.65 ? 3 : x > 0.35 ? 2 : 1;
            }
        }
    }
    return grid;
}

// Find the (year, column offset) where the pattern's negative space overlaps the
// fewest of the user's real commits — i.e. the emptiest place to paint.
export function bestPlacement(pattern: boolean[][]): { year: number; offset: number; conflicts: number } | null {
    const width = pattern[0]?.length ?? 0;
    if (width === 0) return null;

    let best: { year: number; offset: number; conflicts: number } | null = null;

    for (const year of YEARS) {
        const data = yearContributions(year);
        for (let off = 0; off + width <= WEEKS; off++) {
            let conflicts = 0;
            for (let c = 0; c < width; c++) {
                for (let r = 0; r < DAYS; r++) {
                    if (data[r][off + c] > 0 && !pattern[r][c]) conflicts++;
                }
            }
            if (!best || conflicts < best.conflicts) best = { year, offset: off, conflicts };
            if (conflicts === 0) return best;
        }
    }
    return best;
}

// Oracle reclaims an Always Free instance only when CPU p95, network AND memory all
// sit under 20% across a 7-day window — the conditions are ANDed, so breaking one is
// enough (PRD 2.1). Memory is the cheap one to break: this holds ~2.5 GB resident at
// zero CPU cost, where the widely-circulated cron-burns-CPU alternative would have to
// sustain roughly 0.8 OCPU continuously, forever, to move a 7-day 95th percentile.
//
// This is an inference from Oracle's documented criteria, not an Oracle-endorsed
// technique. Watch the instance's reported metrics rather than assuming it works.
const MB = Number(process.env.BALLAST_MB || 2560);
const PAGE = 4096;
const RETOUCH_MS = 60 * 1000;

// alloc() zero-fills, so every page is written and therefore resident. Allocating
// without touching would reserve address space the kernel never backs, and the
// utilization metric would not move at all.
const ballast = Buffer.alloc(MB * 1024 * 1024);

console.log(`ballast: holding ${MB} MB resident`);

// Cheap insurance against the pages being swapped back out on a box that has swap.
// Deliberately not unref'd: this timer is also what keeps the process alive.
setInterval(() => {
    for (let i = 0; i < ballast.length; i += PAGE) ballast[i] = 1;
}, RETOUCH_MS);

// Oracle reclaims an Always Free VM only when CPU, network and memory all stay under
// 20% for 7 days. Holding memory breaks that at no CPU cost. This reads Oracle's
// documented rule. Oracle does not endorse it, so watch the VM's metrics.
const MB = Number(process.env.BALLAST_MB || 2560);
const PAGE = 4096;
const RETOUCH_MS = 60 * 1000;

// alloc() zero-fills, which makes every page resident.
const ballast = Buffer.alloc(MB * 1024 * 1024);

console.log(`ballast: holding ${MB} MB resident`);

// Touching the pages keeps them out of swap. The timer also keeps the process alive.
setInterval(() => {
    for (let i = 0; i < ballast.length; i += PAGE) ballast[i] = 1;
}, RETOUCH_MS);

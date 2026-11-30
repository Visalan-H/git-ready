const RateLimit = require('../models/RateLimit');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// The TTL monitor only runs about once a minute, and a count that outlives its window
// costs nothing, so documents are kept a little past the window's end.
const EXPIRY_GRACE_MS = 5 * MINUTE;

// One atomic upsert per request. Two first requests can race on the insert, and the
// loser's single retry becomes a plain increment.
async function hit(id, expiresAt) {
    const increment = () =>
        RateLimit.findOneAndUpdate(
            { _id: id },
            { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
            { upsert: true, new: true },
        );

    try {
        return (await increment()).count;
    } catch (err) {
        if (err.code !== 11000) throw err;
        return (await increment()).count;
    }
}

function wait(ms) {
    const minutes = Math.ceil(ms / MINUTE);

    if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

    const hours = Math.ceil(ms / HOUR);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

// Per-account limit, mounted after requireAuth. Keyed on the GitHub id, not the document
// _id, so deleting the account and signing in again does not reset a count. Counts live
// in MongoDB because each serverless instance would keep its own tally in memory.
// Routes with the same name share a budget.
// `error` and `code` replace the default "Too many" answer when the caller has a better one.
// `refundFailures` gives the slot back when the request ends in a 4xx or 5xx, so a
// request that never got its result does not spend the budget.
function rateLimit({ name, limit, windowMs, what, error, code, refundFailures }) {
    return async function limited(req, res, next) {
        const now = Date.now();
        const window = Math.floor(now / windowMs);
        const resetAt = (window + 1) * windowMs;
        const id = `${req.user.githubId}:${name}:${window}`;

        let count;

        try {
            count = await hit(id, new Date(resetAt + EXPIRY_GRACE_MS));
        } catch (err) {
            // Fails closed when the store is down.
            return next(err);
        }

        if (count <= limit) {
            if (refundFailures) {
                res.on('finish', () => {
                    if (res.statusCode < 400) return;

                    RateLimit.updateOne({ _id: id }, { $inc: { count: -1 } }).catch((err) =>
                        console.error('Could not refund a rate-limit slot:', err.message),
                    );
                });
            }

            return next();
        }

        res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
        res.status(429).json({
            error: error ?? `Too many ${what}. Try again in ${wait(resetAt - now)}.`,
            ...(code ? { code } : {}),
        });
    };
}

module.exports = { rateLimit, MINUTE, HOUR };

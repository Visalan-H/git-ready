const RateLimit = require('../models/RateLimit');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// The TTL monitor only runs about once a minute, and a count that outlives its window
// costs nothing, so documents are kept a little past the window's end.
const EXPIRY_GRACE_MS = 5 * MINUTE;

/**
 * Count one request against `id` and return the new total.
 *
 * The increment is a single atomic upsert, so two requests arriving together cannot
 * both read the same count. Two upserts racing to create the document can collide on
 * the id, and the loser gets a duplicate-key error. By then the document exists, so
 * one retry lands as a plain increment.
 */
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

/**
 * Cap how often one account can use a route. Mount it after requireAuth.
 *
 * The count lives in MongoDB rather than in memory because the API runs on
 * serverless instances: each one would keep its own tally, and a fresh instance
 * would start from zero. Limits are per account, not per IP, since every route worth
 * limiting already requires a signed-in user.
 *
 * Windows are fixed, so a burst that straddles a boundary can reach twice the limit.
 * That is fine for what this guards, the LLM bill and the worker's disk.
 *
 * @param name     Routes that share a name share a budget.
 * @param limit    Requests allowed per window.
 * @param windowMs Window length.
 * @param what     Plural noun for the refusal, e.g. "suggestions".
 */
function rateLimit({ name, limit, windowMs, what }) {
    return async function limited(req, res, next) {
        const now = Date.now();
        const window = Math.floor(now / windowMs);
        const resetAt = (window + 1) * windowMs;

        let count;

        try {
            count = await hit(
                `${req.user._id}:${name}:${window}`,
                new Date(resetAt + EXPIRY_GRACE_MS),
            );
        } catch (err) {
            // Fails closed. A limiter that waves everything through when its store is
            // down is no limit at the one moment something is already going wrong.
            return next(err);
        }

        if (count <= limit) return next();

        res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
        res.status(429).json({ error: `Too many ${what}. Try again in ${wait(resetAt - now)}.` });
    };
}

module.exports = { rateLimit, MINUTE, HOUR };

const { load, fakeRes } = require('./helpers');
const { test, expect } = require('bun:test');

/** The limiter module over an in-memory stand-in for the RateLimit collection. */
function limiterModule({ fail, collideOnce } = {}) {
    const counts = new Map();
    let collisions = collideOnce ? 1 : 0;

    const RateLimit = {
        findOneAndUpdate: async ({ _id }) => {
            if (fail) throw new Error('database down');
            if (collisions > 0) {
                collisions -= 1;
                throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
            }

            counts.set(_id, (counts.get(_id) ?? 0) + 1);
            return { count: counts.get(_id) };
        },
    };

    const loaded = load('../middleware/rateLimitMiddleware', { '../models/RateLimit': RateLimit });

    return { ...loaded, counts };
}

function limiter(store) {
    const { rateLimit, HOUR, counts } = limiterModule(store);

    return { limited: rateLimit({ name: 'test', limit: 2, windowMs: HOUR, what: 'things' }), counts };
}

async function call(limited, userId = 'user-1') {
    const res = fakeRes();
    res.headers = {};
    res.set = (name, value) => {
        res.headers[name] = value;
        return res;
    };

    let passed = false;
    let error;

    await limited({ user: { _id: userId } }, res, (err) => {
        passed = !err;
        error = err;
    });

    return { passed, error, res };
}

test('requests under the limit pass, and the first one over is a 429 that says when to retry', async () => {
    const { limited } = limiter();

    expect((await call(limited)).passed).toBe(true);
    expect((await call(limited)).passed).toBe(true);

    const { passed, res } = await call(limited);

    expect(passed).toBe(false);
    expect(res.statusCode).toBe(429);
    expect(res.body.error).toMatch(/^Too many things\. Try again in \d+ minutes?\.$/);
    expect(Number(res.headers['Retry-After'])).toBeGreaterThan(0);
});

test('each account has its own budget', async () => {
    const { limited } = limiter();

    await call(limited, 'user-1');
    await call(limited, 'user-1');

    expect((await call(limited, 'user-1')).passed).toBe(false);
    expect((await call(limited, 'user-2')).passed).toBe(true);
});

test('limiters with different names count separately for the same account', async () => {
    const { rateLimit, HOUR } = limiterModule();
    const a = rateLimit({ name: 'a', limit: 1, windowMs: HOUR, what: 'things' });
    const b = rateLimit({ name: 'b', limit: 1, windowMs: HOUR, what: 'things' });

    expect((await call(a)).passed).toBe(true);
    expect((await call(a)).passed).toBe(false);
    expect((await call(b)).passed).toBe(true);
});

test('a request that loses the race to open a window is still counted', async () => {
    const { limited, counts } = limiter({ collideOnce: true });

    expect((await call(limited)).passed).toBe(true);
    expect([...counts.values()]).toEqual([1]);
});

test('a store failure refuses the request instead of waving it through', async () => {
    const { limited } = limiter({ fail: true });
    const { passed, error } = await call(limited);

    expect(passed).toBe(false);
    expect(error.message).toBe('database down');
});

test('a limit with its own error and code answers with those in place of the default', async () => {
    const { rateLimit, HOUR } = limiterModule();
    const limited = rateLimit({ name: 'trial', limit: 1, windowMs: HOUR, what: 'tries', error: 'Add a key', code: 'needs-key' });

    await call(limited);
    const { res } = await call(limited);

    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({ error: 'Add a key', code: 'needs-key' });
});

const { load, fakeRes, httpError } = require('./helpers');
const { test, expect } = require('bun:test');
const { encryptGroqKey, decryptGroqKey } = require('../services/crypto');

// --- suggestions on the user's own key ---------------------------------------------

const github = {
    getCommitPatch: async () => ({ patch: '+x', filenames: ['a.js'], currentMessage: 'wip' }),
};

function suggestController(suggest = async () => 'feat: x') {
    return load('../controllers/suggestController', {
        '../services/github': github,
        '../services/suggest': { suggestMessage: suggest, MAX_PATCH_CHARS: 100 },
    });
}

function req(groqKey) {
    return {
        user: { accessToken: 'stored-token', groqKey },
        params: { owner: 'me', repo: 'app' },
        body: { sha: 'a'.repeat(40) },
    };
}

async function withSharedKey(value, fn) {
    const before = process.env.GROQ_API_KEY;
    if (value === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = value;

    try {
        await fn();
    } finally {
        if (before === undefined) delete process.env.GROQ_API_KEY;
        else process.env.GROQ_API_KEY = before;
    }
}

test('a user with their own key spends it, not the shared one', async () => {
    const keys = [];
    const { getSuggestion } = suggestController(async (input, apiKey) => (keys.push(apiKey), 'feat: x'));

    await withSharedKey('shared-key', () => getSuggestion(req(encryptGroqKey('own-key')), fakeRes()));

    expect(keys).toEqual(['own-key']);
});

test('a user without a key spends the shared one', async () => {
    const keys = [];
    const { getSuggestion } = suggestController(async (input, apiKey) => (keys.push(apiKey), 'feat: x'));

    await withSharedKey('shared-key', () => getSuggestion(req(undefined), fakeRes()));

    expect(keys).toEqual(['shared-key']);
});

test('with no shared key and no own key, the answer asks for a key', async () => {
    const { getSuggestion } = suggestController();
    const res = fakeRes();

    await withSharedKey(undefined, () => getSuggestion(req(undefined), res));

    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('needs-key');
});

test('an own key Groq rejects says so, so the user knows to replace it', async () => {
    const { getSuggestion } = suggestController(async () => Promise.reject(httpError(401)));
    const res = fakeRes();

    await getSuggestion(req(encryptGroqKey('own-key')), res);

    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('bad-key');
});

test('an own key over its Groq rate limit is a 429, which stops a Fix all run', async () => {
    const { getSuggestion } = suggestController(async () => Promise.reject(httpError(429)));
    const res = fakeRes();

    await getSuggestion(req(encryptGroqKey('own-key')), res);

    expect(res.statusCode).toBe(429);
});

test('a shared key rejection stays a plain outage, since the user cannot fix it', async () => {
    const { getSuggestion } = suggestController(async () => Promise.reject(httpError(401)));
    const res = fakeRes();

    await withSharedKey('shared-key', () => getSuggestion(req(undefined), res));

    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBeUndefined();
});

// --- saving and removing the key --------------------------------------------------

const GOOD_KEY = `gsk_${'a'.repeat(52)}`;

function keyController(works = async () => true) {
    const updates = [];
    const User = { updateOne: async (filter, update) => updates.push({ filter, update }) };
    const loaded = load('../controllers/keyController', {
        '../models/User': User,
        '../services/suggest': { keyWorks: works },
    });
    return { ...loaded, updates };
}

const keyReq = (key) => ({ user: { _id: 'u1' }, body: { key } });

test.each([[''], ['short'], ['a key with spaces that is long enough'], [undefined], [42]])(
    'a key shaped like %p is refused before Groq is called',
    async (key) => {
        let called = false;
        const { saveGroqKey, updates } = keyController(async () => (called = true));
        const res = fakeRes();

        await saveGroqKey(keyReq(key), res);

        expect(res.statusCode).toBe(400);
        expect(called).toBe(false);
        expect(updates).toEqual([]);
    },
);

test('a key Groq rejects is not saved', async () => {
    const { saveGroqKey, updates } = keyController(async () => false);
    const res = fakeRes();

    await saveGroqKey(keyReq(GOOD_KEY), res);

    expect(res.statusCode).toBe(400);
    expect(updates).toEqual([]);
});

test('Groq being down is a 502, not a rejected key', async () => {
    const { saveGroqKey, updates } = keyController(async () => Promise.reject(new Error('down')));
    const res = fakeRes();

    await saveGroqKey(keyReq(GOOD_KEY), res);

    expect(res.statusCode).toBe(502);
    expect(updates).toEqual([]);
});

test('a working key is trimmed and saved encrypted, never as plain text', async () => {
    const { saveGroqKey, updates } = keyController();
    const res = fakeRes();

    await saveGroqKey(keyReq(`  ${GOOD_KEY}\n`), res);

    expect(res.body).toEqual({ hasGroqKey: true });
    expect(updates[0].filter).toEqual({ _id: 'u1' });
    expect(updates[0].update.groqKey).not.toContain(GOOD_KEY);
    expect(decryptGroqKey(updates[0].update.groqKey)).toBe(GOOD_KEY);
});

test('removing the key unsets it', async () => {
    const { deleteGroqKey, updates } = keyController();
    const res = fakeRes();

    await deleteGroqKey({ user: { _id: 'u1' } }, res);

    expect(updates[0].update).toEqual({ $unset: { groqKey: 1 } });
    expect(res.body).toEqual({ hasGroqKey: false });
});

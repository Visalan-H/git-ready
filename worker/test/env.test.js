const { test, expect, afterEach } = require('bun:test');
const loadEnv = require('../env');

const saved = { ...process.env };

afterEach(() => {
    process.env = { ...saved };
});

test('a frontend origin with a trailing slash is refused at boot', () => {
    Object.assign(process.env, { WORKER_SHARED_SECRET: 's', FRONTEND_URL: 'https://app.example.com/' });
    expect(() => loadEnv()).toThrow('FRONTEND_URL');
});

test('a bare frontend origin loads', () => {
    Object.assign(process.env, { WORKER_SHARED_SECRET: 's', FRONTEND_URL: 'https://app.example.com' });
    expect(() => loadEnv()).not.toThrow();
});

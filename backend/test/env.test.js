require('./helpers');
const { test, expect, afterEach } = require('bun:test');
const loadEnv = require('../env');

const saved = { ...process.env };

afterEach(() => {
    process.env = { ...saved };
});

function production(overrides) {
    Object.assign(process.env, {
        MONGODB_URI: 'mongodb://db.test',
        NODE_ENV: 'production',
        WORKER_URL: 'https://jobs.example.com',
        FRONTEND_URL: 'https://app.example.com',
        ...overrides,
    });
}

test('a production config with an https worker and a bare frontend origin loads', () => {
    production();
    expect(() => loadEnv()).not.toThrow();
});

test('production refuses a worker reached over plain http', () => {
    production({ WORKER_URL: 'http://jobs.example.com' });
    expect(() => loadEnv()).toThrow('WORKER_URL');
});

test('production refuses a frontend origin with a trailing slash, which CORS would never match', () => {
    production({ FRONTEND_URL: 'https://app.example.com/' });
    expect(() => loadEnv()).toThrow('FRONTEND_URL');
});

test('production refuses a worker url with a trailing slash, which would build // paths', () => {
    production({ WORKER_URL: 'https://jobs.example.com/' });
    expect(() => loadEnv()).toThrow('WORKER_URL');
});

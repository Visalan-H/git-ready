const dotenv = require('dotenv');

// Short on purpose. The worker never reads the database or decrypts anything, so no
// database URL or encryption key belongs here.
const REQUIRED = ['WORKER_SHARED_SECRET', 'FRONTEND_URL'];

// Must be called by every entry point before anything that reads process.env.
function loadEnv() {
    dotenv.config();

    const missing = REQUIRED.filter((key) => !process.env[key]);

    if (missing.length) {
        throw new Error(`Missing env vars: ${missing.join(', ')}`);
    }

    // It is the CORS origin for the event stream, and a browser origin never ends in
    // a slash, so one here would block every progress stream.
    if (process.env.FRONTEND_URL.endsWith('/')) {
        throw new Error('FRONTEND_URL must not end with a slash');
    }
}

module.exports = loadEnv;

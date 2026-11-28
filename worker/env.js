const dotenv = require('dotenv');

// Deliberately short, and the shortness is the point. This box never reads the
// database and never decrypts anything: the API decrypts the GitHub token and ships
// it in the job payload (PRD 2.2). So MONGODB_URI, ENCRYPTION_KEY, ENCRYPTION_SALT,
// JWT_SECRET and GITHUB_CLIENT_SECRET have no business here — if one of them ever
// shows up in this list, something has gone wrong with the split.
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

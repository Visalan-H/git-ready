const dotenv = require('dotenv');

const REQUIRED = [
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
    'GITHUB_CALLBACK_URL',
    'FRONTEND_URL',
    'MONGODB_URI',
    'JWT_SECRET',
    'ENCRYPTION_KEY',
    'ENCRYPTION_SALT',
    'WORKER_URL',
    'WORKER_SHARED_SECRET',
    // ANTHROPIC_API_KEY is deliberately not required: message suggestions are opt-in, and
    // the app must boot and run without them. When the key is absent the suggest route
    // reports the feature unavailable and every other feature works (PRD 6).
];

function loadEnv() {
    dotenv.config();

    const missing = REQUIRED.filter((key) => !process.env[key]);

    if (missing.length) {
        throw new Error(`Missing env vars: ${missing.join(', ')}`);
    }
}

module.exports = loadEnv;

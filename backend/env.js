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
    'GROQ_ENCRYPTION_KEY',
    'WORKER_URL',
    'WORKER_SHARED_SECRET',
    // GROQ_API_KEY is optional. Without it there is no free trial, and only users
    // with their own Groq key get suggestions.
];

function loadEnv() {
    dotenv.config();

    const missing = REQUIRED.filter((key) => !process.env[key]);

    if (missing.length) {
        throw new Error(`Missing env vars: ${missing.join(', ')}`);
    }

    if (process.env.NODE_ENV === 'production') {
        // The job payload carries the user's decrypted GitHub token.
        if (!process.env.WORKER_URL.startsWith('https://')) {
            throw new Error('WORKER_URL must use https in production');
        }

        // CORS compares origins exactly, and a browser origin never ends in a slash.
        // The worker URL gets paths appended, and a double slash routes nowhere.
        for (const key of ['FRONTEND_URL', 'WORKER_URL']) {
            if (process.env[key].endsWith('/')) {
                throw new Error(`${key} must not end with a slash`);
            }
        }
    }
}

module.exports = loadEnv;

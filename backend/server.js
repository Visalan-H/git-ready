const loadEnv = require('./env');

loadEnv();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const connect = require('./db');
const authRoutes = require('./routes/authRoutes');
const repoRoutes = require('./routes/repoRoutes');
const cliRoutes = require('./routes/cliRoutes');
const userRoutes = require('./routes/userRoutes');
const { requireSameOrigin } = require('./middleware/originMiddleware');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
});
const PORT = process.env.PORT || 3000;

// Before the body parser: a body it rejects skips every later middleware, and an
// answer without CORS headers reaches the frontend as a bare network error.
app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }));
app.use(cookieParser());
// The default 100 KB refuses a large edit set; a rewrite of every commit with long
// messages fits well inside 1 MB.
app.use(express.json({ limit: '1mb' }));
app.use(requireSameOrigin);

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

app.use(async (req, res, next) => {
    try {
        await connect();
        next();
    } catch (err) {
        console.error('Database unavailable:', err.message);
        res.status(503).json({ error: 'Database unavailable' });
    }
});

app.use('/api/auth', authRoutes);
app.use('/api/cli', cliRoutes);
app.use('/api/repos', repoRoutes);
app.use('/api/users', userRoutes);

app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.message);

    if (res.headersSent) return next(err);

    if (err.status === 413) {
        return res.status(413).json({ error: 'Request is too large. Stage fewer edits and try again.' });
    }

    // A body that is not JSON arrives here from express.json marked 400. That is the
    // caller's mistake, so it stays a 400 rather than reading as a server crash.
    if (err.status >= 400 && err.status < 500) {
        return res.status(err.status).json({ error: 'Bad request' });
    }

    res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
    console.log(`server running on http://localhost:${PORT}`);
});
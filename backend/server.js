const loadEnv = require('./env');

loadEnv();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const connect = require('./db');
const authRoutes = require('./routes/authRoutes');
const repoRoutes = require('./routes/repoRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }));
app.use(cookieParser());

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
app.use('/api/repos', repoRoutes);


app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.message);

    if (res.headersSent) return next(err);

    res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
    console.log(`server running on http://localhost:${PORT}`);
});
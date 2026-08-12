const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');

// Fail loudly at boot rather than building broken GitHub URLs at request time.
const missingEnv = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_CALLBACK_URL', 'FRONTEND_URL']
    .filter((key) => !process.env[key]);

if (missingEnv.length) {
    throw new Error(`Missing env vars: ${missingEnv.join(', ')}`);
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }));
app.use(cookieParser());

app.get('/', (req, res) => {
    res.send('Hello, world!');
});

app.use('/auth', authRoutes);

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
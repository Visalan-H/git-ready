const express = require('express');
const { githubUrl, callback, me, logout, disconnect } = require('../controllers/authController');
const { saveGroqKey, deleteGroqKey } = require('../controllers/keyController');
const { requireAuth, requireAuthOrCli } = require('../middleware/authMiddleware');
const { rateLimit, HOUR } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// Each save calls Groq, so the route must not become a free key checker.
const keySaves = rateLimit({ name: 'groq-key', limit: 10, windowMs: HOUR, what: 'key changes' });

router.get('/github/url', githubUrl);
router.get('/github/callback', callback);
router.get('/me', requireAuthOrCli, me);
router.post('/logout', requireAuth, logout);
router.post('/disconnect', requireAuth, disconnect);
router.put('/groq-key', requireAuth, keySaves, saveGroqKey);
router.delete('/groq-key', requireAuth, deleteGroqKey);

module.exports = router;

const express = require('express');
const { startLogin, lookupLogin, approveLogin, denyLogin, pollLogin } = require('../controllers/cliController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireExactOrigin } = require('../middleware/originMiddleware');
const { rateLimit, ipRateLimit, HOUR } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const creations = ipRateLimit({ name: 'cli-login', limit: 30, windowMs: HOUR, what: 'login requests' });
const polls = ipRateLimit({ name: 'cli-poll', limit: 1200, windowMs: HOUR, what: 'login checks' });
// Lookup, approve and deny share this budget, so a signed-in attacker cannot walk the code space.
const codes = rateLimit({ name: 'cli-code', limit: 20, windowMs: HOUR, what: 'code attempts' });

router.post('/login', creations, startLogin);
router.post('/login/token', polls, pollLogin);
router.post('/login/lookup', requireExactOrigin, requireAuth, codes, lookupLogin);
router.post('/login/approve', requireExactOrigin, requireAuth, codes, approveLogin);
router.post('/login/deny', requireExactOrigin, requireAuth, codes, denyLogin);

module.exports = router;

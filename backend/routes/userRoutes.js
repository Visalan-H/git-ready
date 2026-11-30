const express = require('express');
const { lookupUser } = require('../controllers/userController');
const { requireAuth } = require('../middleware/authMiddleware');
const { rateLimit, HOUR } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// Typing in the author picker can fire a lookup per pause.
const lookups = rateLimit({ name: 'user-lookup', limit: 300, windowMs: HOUR, what: 'username lookups' });

router.get('/:login', requireAuth, lookups, lookupUser);

module.exports = router;

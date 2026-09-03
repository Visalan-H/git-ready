const express = require('express');
const { githubUrl, callback, me, logout, disconnect } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/github/url', githubUrl);
router.get('/github/callback', callback);
router.get('/me', requireAuth, me);
router.post('/logout', requireAuth, logout);
router.post('/disconnect', requireAuth, disconnect);

module.exports = router;

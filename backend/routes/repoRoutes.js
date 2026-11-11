const express = require('express');
const { getRepos, getCommits } = require('../controllers/repoController');
const { startRewrite } = require('../controllers/rewriteController');
const { getBackups, startRestore } = require('../controllers/restoreController');
const { getAudit } = require('../controllers/auditController');
const { getSuggestion, getPatch } = require('../controllers/suggestController');
const { requireAuth } = require('../middleware/authMiddleware');
const { rateLimit, HOUR } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// A rewrite and a restore each cost the worker a full clone, so they share one budget.
// Twenty an hour is far more than cleaning up a repo takes.
const jobs = rateLimit({ name: 'jobs', limit: 20, windowMs: HOUR, what: 'rewrites' });

// Each suggestion spends the LLM key. The audit shows 100 commits and "rewrite all"
// asks for every vague one, so the hourly budget covers a few full passes. The daily
// one bounds what a single account can cost.
const suggestions = [
    rateLimit({ name: 'suggest-hour', limit: 300, windowMs: HOUR, what: 'suggestions' }),
    rateLimit({ name: 'suggest-day', limit: 1000, windowMs: 24 * HOUR, what: 'suggestions' }),
];

router.get('/', requireAuth, getRepos);
router.get('/:owner/:repo/commits', requireAuth, getCommits);
router.get('/:owner/:repo/commits/:sha/patch', requireAuth, getPatch);
router.get('/:owner/:repo/audit', requireAuth, getAudit);
router.post('/:owner/:repo/rewrite', requireAuth, jobs, startRewrite);
router.get('/:owner/:repo/backups', requireAuth, getBackups);
router.post('/:owner/:repo/restore', requireAuth, jobs, startRestore);
router.post('/:owner/:repo/suggest', requireAuth, suggestions, getSuggestion);

module.exports = router;

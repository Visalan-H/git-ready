const express = require('express');
const { getRepos, getCommits } = require('../controllers/repoController');
const { startRewrite } = require('../controllers/rewriteController');
const { getBackups, startRestore, deleteBackup } = require('../controllers/restoreController');
const { getAudit } = require('../controllers/auditController');
const { getSuggestion, getPatch } = require('../controllers/suggestController');
const { requireAuth } = require('../middleware/authMiddleware');
const { rateLimit, HOUR } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// Express decodes %2F in a param, so "x%2F..%2Fme" would otherwise reach GitHub URLs
// built from these as a path of its own.
// GitHub allows a leading dot, as in ".github", but "." and ".." are path steps.
const NAME = /^(?!\.\.?$)[A-Za-z0-9._][A-Za-z0-9._-]*$/;

function checkName(req, res, next, value) {
    if (!NAME.test(value)) return res.status(400).json({ error: 'Invalid repository name' });

    next();
}

router.param('owner', checkName);
router.param('repo', checkName);

// A rewrite and a restore each cost the worker a full clone, so they share one budget.
// Twenty an hour is far more than cleaning up a repo takes.
const jobs = rateLimit({ name: 'jobs', limit: 20, windowMs: HOUR, what: 'rewrites' });

// Deleting is one cheap GitHub call, so it gets its own budget and does not eat the
// rewrites above.
const deletes = rateLimit({ name: 'backup-delete', limit: 60, windowMs: HOUR, what: 'deletions' });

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
router.post('/:owner/:repo/backups/delete', requireAuth, deletes, deleteBackup);
router.post('/:owner/:repo/suggest', requireAuth, suggestions, getSuggestion);

module.exports = router;

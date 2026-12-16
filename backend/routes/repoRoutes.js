const express = require('express');
const { getRepos, setVisibility } = require('../controllers/repoController');
const { startRewrite } = require('../controllers/rewriteController');
const { getBackups, startRestore, deleteBackup } = require('../controllers/restoreController');
const { getAudit } = require('../controllers/auditController');
const { getSuggestion, getPatch } = require('../controllers/suggestController');
const { requireAuth, requireAuthOrCli } = require('../middleware/authMiddleware');
const { rateLimit, HOUR } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// Express decodes %2F, so "x%2F..%2Fme" could climb a GitHub URL. "." and ".." are
// path steps, but a leading dot, as in ".github", is legal.
const NAME = /^(?!\.\.?$)[A-Za-z0-9._][A-Za-z0-9._-]*$/;

function checkName(req, res, next, value) {
    if (!NAME.test(value)) return res.status(400).json({ error: 'Invalid repository name' });

    next();
}

router.param('owner', checkName);
router.param('repo', checkName);

// The website sends the full 40-character id.
const SHA = /^[0-9a-f]{40}$/i;

router.param('sha', (req, res, next, value) => {
    if (!SHA.test(value)) return res.status(400).json({ error: 'Invalid commit id' });

    next();
});

// A rewrite and a restore each cost a full clone, so they share one budget.
const jobs = rateLimit({ name: 'jobs', limit: 20, windowMs: HOUR, what: 'rewrites' });

const deletes = rateLimit({ name: 'backup-delete', limit: 60, windowMs: HOUR, what: 'deletions' });

// Each listing runs git ls-remote on the worker.
const backups = rateLimit({ name: 'backups', limit: 120, windowMs: HOUR, what: 'backup lookups' });

// The shared key pays for a few tries a day. Users who brought their own key skip it.
// A try that fails (bad request, GitHub or Groq down) gets its slot back.
const trial = rateLimit({
    name: 'suggest-trial',
    limit: 3,
    windowMs: 24 * HOUR,
    what: 'free suggestions',
    error: 'Free suggestions are used up for today. Add your own Groq key in the account menu to keep going.',
    code: 'needs-key',
    refundFailures: true,
});

// With no shared key there is no trial to spend, and the handler asks for a key.
function trialUnlessOwnKey(req, res, next) {
    if (req.user.groqKey || !process.env.GROQ_API_KEY) return next();
    return trial(req, res, next);
}

// The hourly budget covers a few "Fix all" passes on the user's own key.
const suggestions = [
    rateLimit({ name: 'suggest-hour', limit: 300, windowMs: HOUR, what: 'suggestions' }),
    rateLimit({ name: 'suggest-day', limit: 1000, windowMs: 24 * HOUR, what: 'suggestions' }),
    trialUnlessOwnKey,
];

const visibility = rateLimit({ name: 'visibility', limit: 20, windowMs: HOUR, what: 'visibility changes' });

router.get('/', requireAuthOrCli, getRepos);
router.get('/:owner/:repo/commits/:sha/patch', requireAuth, getPatch);
router.get('/:owner/:repo/audit', requireAuthOrCli, getAudit);
router.post('/:owner/:repo/rewrite', requireAuthOrCli, jobs, startRewrite);
router.get('/:owner/:repo/backups', requireAuthOrCli, backups, getBackups);
router.post('/:owner/:repo/restore', requireAuth, jobs, startRestore);
router.post('/:owner/:repo/backups/delete', requireAuth, deletes, deleteBackup);
router.post('/:owner/:repo/suggest', requireAuthOrCli, suggestions, getSuggestion);
router.post('/:owner/:repo/visibility', requireAuth, visibility, setVisibility);

module.exports = router;

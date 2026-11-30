const express = require('express');
const { getRepos, getCommits, setVisibility } = require('../controllers/repoController');
const { startRewrite } = require('../controllers/rewriteController');
const { getBackups, startRestore, deleteBackup } = require('../controllers/restoreController');
const { getAudit } = require('../controllers/auditController');
const { getSuggestion, getPatch } = require('../controllers/suggestController');
const { requireAuth } = require('../middleware/authMiddleware');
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

// A rewrite and a restore each cost a full clone, so they share one budget.
const jobs = rateLimit({ name: 'jobs', limit: 20, windowMs: HOUR, what: 'rewrites' });

const deletes = rateLimit({ name: 'backup-delete', limit: 60, windowMs: HOUR, what: 'deletions' });

// The shared key pays for a few tries a day. Users who brought their own key skip it.
const trial = rateLimit({
    name: 'suggest-trial',
    limit: 3,
    windowMs: 24 * HOUR,
    what: 'free suggestions',
    error: 'Free suggestions are used up for today. Add your own Groq key in the account menu to keep going.',
    code: 'needs-key',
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

router.get('/', requireAuth, getRepos);
router.get('/:owner/:repo/commits', requireAuth, getCommits);
router.get('/:owner/:repo/commits/:sha/patch', requireAuth, getPatch);
router.get('/:owner/:repo/audit', requireAuth, getAudit);
router.post('/:owner/:repo/rewrite', requireAuth, jobs, startRewrite);
router.get('/:owner/:repo/backups', requireAuth, getBackups);
router.post('/:owner/:repo/restore', requireAuth, jobs, startRestore);
router.post('/:owner/:repo/backups/delete', requireAuth, deletes, deleteBackup);
router.post('/:owner/:repo/suggest', requireAuth, suggestions, getSuggestion);
router.post('/:owner/:repo/visibility', requireAuth, visibility, setVisibility);

module.exports = router;

const express = require('express');
const { getRepos, getCommits, getMergedPulls } = require('../controllers/repoController');
const { startRewrite } = require('../controllers/rewriteController');
const { getBackups, startRestore } = require('../controllers/restoreController');
const { getAudit } = require('../controllers/auditController');
const { getSuggestion, getPatch } = require('../controllers/suggestController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, getRepos);
router.get('/:owner/:repo/commits', requireAuth, getCommits);
router.get('/:owner/:repo/commits/:sha/patch', requireAuth, getPatch);
router.get('/:owner/:repo/audit', requireAuth, getAudit);
router.post('/:owner/:repo/rewrite', requireAuth, startRewrite);
router.get('/:owner/:repo/backups', requireAuth, getBackups);
router.post('/:owner/:repo/restore', requireAuth, startRestore);
router.post('/:owner/:repo/suggest', requireAuth, getSuggestion);
router.post('/:owner/:repo/pulls/merged', requireAuth, getMergedPulls);

module.exports = router;

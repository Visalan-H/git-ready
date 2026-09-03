const express = require('express');
const { getRepos, getCommits } = require('../controllers/repoController');
const { startRewrite } = require('../controllers/rewriteController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, getRepos);
router.get('/:owner/:repo/commits', requireAuth, getCommits);
router.post('/:owner/:repo/rewrite', requireAuth, startRewrite);

module.exports = router;

const express = require('express');
const { startLogin, callback, getSession, endSession } = require('../controllers/authController');

const router = express.Router();

router.get('/github/login', startLogin);
router.get('/github/callback', callback);
router.get('/session', getSession);
router.delete('/session', endSession);

module.exports = router;

const User = require('../models/User');
const { encryptGroqKey } = require('../services/crypto');
const { keyWorks } = require('../services/suggest');

// Groq keys are about 56 characters today. The bounds only stop junk before the live check.
const KEY_SHAPE = /^\S{20,200}$/;

async function saveGroqKey(req, res) {
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';

    if (!KEY_SHAPE.test(key)) {
        return res.status(400).json({ error: 'That does not look like a Groq key' });
    }

    let works;

    try {
        works = await keyWorks(key);
    } catch (err) {
        // Never log the axios error: its config.headers hold the key.
        console.error('Groq key check failed:', err.message);
        return res.status(502).json({ error: 'Could not reach Groq to check the key. Try again.' });
    }

    if (!works) {
        return res.status(400).json({ error: 'Groq rejected that key' });
    }

    await User.updateOne({ _id: req.user._id }, { groqKey: encryptGroqKey(key) });
    res.json({ hasGroqKey: true });
}

async function deleteGroqKey(req, res) {
    await User.updateOne({ _id: req.user._id }, { $unset: { groqKey: 1 } });
    res.json({ hasGroqKey: false });
}

module.exports = { saveGroqKey, deleteGroqKey };

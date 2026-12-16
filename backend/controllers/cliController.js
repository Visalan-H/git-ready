const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const CliLogin = require('../models/CliLogin');
const User = require('../models/User');

const INTERVAL_SECONDS = 5;
const LIFETIME_SECONDS = 600;
const TOKEN_LIFETIME = '30d';
// No vowels and no 0, 1, I, O, so a code read off a screen is hard to misread.
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';
const CODE_LENGTH = 8;
const NORMALIZED_CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const OBJECT_ID = /^[0-9a-f]{24}$/i;

const hashOf = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

function newUserCode() {
    let code = '';

    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];

    return code;
}

// Null for anything that cannot be a code, so a lookup never queries on it.
function normalizeCode(typed) {
    if (typeof typed !== 'string') return null;

    const code = typed.replace(/[\s-]/g, '').toUpperCase();

    return NORMALIZED_CODE.test(code) ? code : null;
}

function cleanDevice(device) {
    const name = typeof device === 'string' ? device.replace(/\p{C}/gu, '').trim().slice(0, 60).trim() : '';

    return name || 'Unknown device';
}

const notFound = (res) => res.status(404).json({ error: 'Code not found' });

async function startLogin(req, res) {
    const deviceCode = crypto.randomBytes(32).toString('hex');
    const device = cleanDevice(req.body?.device);
    const expiresAt = new Date(Date.now() + LIFETIME_SECONDS * 1000);

    for (let attempt = 0; attempt < 5; attempt++) {
        const userCode = newUserCode();

        try {
            await CliLogin.create({ deviceHash: hashOf(deviceCode), userCode, device, expiresAt });

            return res.json({
                deviceCode,
                userCode: `${userCode.slice(0, 4)}-${userCode.slice(4)}`,
                verifyUrl: `${process.env.FRONTEND_URL}/cli`,
                interval: INTERVAL_SECONDS,
                expiresIn: LIFETIME_SECONDS,
            });
        } catch (err) {
            if (err.code !== 11000) throw err;
        }
    }

    res.status(503).json({ error: 'Could not start a login. Try again.' });
}

async function lookupLogin(req, res) {
    const userCode = normalizeCode(req.body?.userCode);

    if (!userCode) return notFound(res);

    const login = await CliLogin.findOne({ userCode, status: 'pending', expiresAt: { $gt: new Date() } });

    if (!login) return notFound(res);

    res.json({ requestId: String(login._id), device: login.device, createdAt: login.createdAt });
}

// One atomic update, so a request is settled once and a denied one is never approved.
function settle(status) {
    return async function settled(req, res) {
        const userCode = normalizeCode(req.body?.userCode);
        const requestId = req.body?.requestId;

        if (!userCode || typeof requestId !== 'string' || !OBJECT_ID.test(requestId)) return notFound(res);

        const login = await CliLogin.findOneAndUpdate(
            { _id: requestId, userCode, status: 'pending', expiresAt: { $gt: new Date() } },
            { $set: { status, ...(status === 'approved' && { userId: req.user._id, sessionVersion: req.user.sessionVersion }) } },
            { new: true },
        );

        if (!login) return notFound(res);

        res.json({ status });
    };
}

async function pollLogin(req, res) {
    const deviceCode = req.body?.deviceCode;
    const deviceHash = typeof deviceCode === 'string' ? hashOf(deviceCode) : null;
    const now = new Date();

    if (!deviceHash) return res.json({ status: 'expired' });

    // One poll per interval wins this update and learns the status. Parallel polls lose it.
    const login = await CliLogin.findOneAndUpdate(
        {
            deviceHash,
            expiresAt: { $gt: now },
            $or: [{ lastPolledAt: null }, { lastPolledAt: { $lte: new Date(now.getTime() - INTERVAL_SECONDS * 1000) } }],
        },
        { $set: { lastPolledAt: now } },
        { new: true },
    );

    if (!login) {
        const live = await CliLogin.findOne({ deviceHash, expiresAt: { $gt: now } });

        if (!live) return res.json({ status: 'expired' });

        const waitMs = INTERVAL_SECONDS * 1000 - (now.getTime() - live.lastPolledAt.getTime());
        res.set('Retry-After', String(Math.min(INTERVAL_SECONDS, Math.max(1, Math.ceil(waitMs / 1000)))));
        return res.status(429).json({ error: 'Polling too fast. Wait for the interval.' });
    }

    if (login.status !== 'approved') return res.json({ status: login.status });

    // Deleting is the redemption, so a token is handed out once.
    const redeemed = await CliLogin.findOneAndDelete({ deviceHash, status: 'approved', expiresAt: { $gt: now } });

    if (!redeemed) return res.json({ status: 'expired' });

    const user = await User.findById(redeemed.userId);

    // A logout between approval and this poll ends the login.
    if (!user || (user.sessionVersion ?? 0) !== redeemed.sessionVersion) return res.json({ status: 'expired' });

    const token = jwt.sign(
        { userId: user._id, sessionVersion: user.sessionVersion, kind: 'cli' },
        process.env.JWT_SECRET,
        { expiresIn: TOKEN_LIFETIME },
    );

    res.json({ status: 'approved', token, username: user.username });
}

module.exports = {
    startLogin,
    lookupLogin,
    approveLogin: settle('approved'),
    denyLogin: settle('denied'),
    pollLogin,
};

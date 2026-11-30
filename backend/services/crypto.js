const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

const deriveKey = (secret) => crypto.scryptSync(secret, process.env.ENCRYPTION_SALT, 32);

// Groq keys get their own key, so a leak of one secret exposes one kind of credential.
const githubKey = deriveKey(process.env.ENCRYPTION_KEY);
const groqKey = deriveKey(process.env.GROQ_ENCRYPTION_KEY);

function seal(key, plaintext) {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('hex')).join(':');
}

function open(key, value) {
    const parts = String(value).split(':');

    if (parts.length !== 3) {
        throw new Error('Stored token is not in the expected encrypted format');
    }

    const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'hex'));

    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || !ciphertext.length) {
        throw new Error('Stored token is malformed');
    }

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

module.exports = {
    encrypt: (plaintext) => seal(githubKey, plaintext),
    decrypt: (value) => open(githubKey, value),
    encryptGroqKey: (plaintext) => seal(groqKey, plaintext),
    decryptGroqKey: (value) => open(groqKey, value),
};

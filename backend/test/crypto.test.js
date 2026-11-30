require('./helpers');
const { test, expect } = require('bun:test');
const { encrypt, decrypt, encryptGroqKey, decryptGroqKey } = require('../services/crypto');

test('a token survives the round trip', () => {
    expect(decrypt(encrypt('gho_example_token'))).toBe('gho_example_token');
});

test('the same token encrypts differently each time, so stored values do not repeat', () => {
    expect(encrypt('same')).not.toBe(encrypt('same'));
});

test('stored values are iv:tag:ciphertext in hex', () => {
    expect(encrypt('x')).toMatch(/^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
});

test('a tampered ciphertext fails authentication instead of decrypting to garbage', () => {
    const [iv, tag, ciphertext] = encrypt('gho_example_token').split(':');
    const flipped = (ciphertext[0] === 'a' ? 'b' : 'a') + ciphertext.slice(1);
    expect(() => decrypt([iv, tag, flipped].join(':'))).toThrow();
});

test('a value without three parts is refused by format', () => {
    expect(() => decrypt('plaintext-token')).toThrow(/expected encrypted format/);
});

test('a Groq key and a GitHub token are locked with different keys, so neither opens the other', () => {
    expect(decryptGroqKey(encryptGroqKey('gsk_example'))).toBe('gsk_example');
    expect(() => decrypt(encryptGroqKey('gsk_example'))).toThrow();
    expect(() => decryptGroqKey(encrypt('gho_example_token'))).toThrow();
});

test('parts of the wrong size are refused as malformed', () => {
    expect(() => decrypt('abcd:ef01:2345')).toThrow(/malformed/);
});

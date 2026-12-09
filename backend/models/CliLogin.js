const mongoose = require('mongoose');

// One pending, approved or denied CLI login. The TTL index cleans up, but the TTL monitor
// runs late, so every query also filters on expiresAt.
const cliLoginSchema = new mongoose.Schema(
    {
        // SHA-256 of the device code. The code itself is never stored.
        deviceHash: { type: String, required: true, unique: true },
        // Uppercase, no dash.
        userCode: { type: String, required: true, unique: true },
        device: { type: String, required: true },
        status: { type: String, enum: ['pending', 'approved', 'denied'], default: 'pending' },
        userId: { type: mongoose.Schema.Types.ObjectId },
        sessionVersion: { type: Number },
        lastPolledAt: { type: Date },
        expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
);

module.exports = mongoose.model('CliLogin', cliLoginSchema);

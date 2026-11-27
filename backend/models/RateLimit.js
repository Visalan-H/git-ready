const mongoose = require('mongoose');

// One document per account, per limit, per time window. The window is part of the id,
// so a new window starts a new count and MongoDB's TTL monitor deletes the old one.
const rateLimitSchema = new mongoose.Schema({
    _id: { type: String },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
});

module.exports = mongoose.model('RateLimit', rateLimitSchema);

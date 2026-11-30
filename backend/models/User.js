const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
    {
        // unique already builds the index; a second `index: true` just duplicates it.
        githubId: { type: String, required: true, unique: true },
        username: { type: String, required: true },
        email: { type: String },
        avatarUrl: { type: String },
        accessToken: { type: String, required: true, select: false },
        // The user's own Groq key, encrypted with its own secret. Without one, suggestions
        // run on the shared key's small daily trial.
        groqKey: { type: String, select: false },
        // Carried in every session JWT. Logout bumps it, which ends every session the
        // account holds, not just the one in this browser.
        sessionVersion: { type: Number, default: 0 },
    },
    { timestamps: true },
);

module.exports = mongoose.model('User', userSchema);

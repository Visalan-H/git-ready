const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
    {
        // unique already builds the index; a second `index: true` just duplicates it.
        githubId: { type: String, required: true, unique: true },
        username: { type: String, required: true },
        email: { type: String },
        avatarUrl: { type: String },
        accessToken: { type: String, required: true, select: false },
    },
    { timestamps: true },
);

module.exports = mongoose.model('User', userSchema);

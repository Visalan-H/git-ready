// What the client reads when a job fails: friendly text, never git output or paths.

const { test, expect } = require('bun:test');
const { GitError } = require('../src/git');
const { friendlyMessage } = require('../src/run');

const noLeak = (message) => {
    expect(message).not.toContain('/var/tmp');
    expect(message).not.toContain('exit 128');
};

test('a failed clone says GitHub could not be reached, without the path', () => {
    const err = new GitError('clone', 128, "Cloning into bare repository '/var/tmp/gitready/abc'...\nfatal: repository not found");
    const message = friendlyMessage(err, 'cloning');

    expect(message).toStartWith('Could not copy the repository from GitHub');
    noLeak(message);
});

test('a rejected sign-in beats the subcommand', () => {
    const err = new GitError('clone', 128, "fatal: Authentication failed for 'https://github.com/a/b.git/'");
    expect(friendlyMessage(err, 'cloning')).toStartWith('GitHub rejected the sign-in');
});

test('a refused push says so', () => {
    const err = new GitError('push', 1, '! [remote rejected] main -> main (protected branch hook declined)');
    expect(friendlyMessage(err, 'pushing')).toStartWith('GitHub refused the push');
});

test('an unknown failure only promises nothing was pushed before the push phase', () => {
    expect(friendlyMessage(new Error('boom at /srv/x'), 'rewriting')).toContain('Nothing was pushed');
    expect(friendlyMessage(new Error('boom'), 'pushing')).not.toContain('Nothing was pushed');
    noLeak(friendlyMessage(new Error('boom at /var/tmp/x'), 'rewriting'));
});

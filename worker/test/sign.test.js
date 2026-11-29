// sign.sh ships inside the download zip and runs on the user's machine, so it gets the
// same scrutiny as the rewrite: it must sign every rewritten commit, leave the shared
// history alone, and change nothing a reader of the log could see. The test signs with
// a throwaway SSH key, which needs ssh-keygen, a POSIX sh and git 2.34 or newer. It is
// skipped where any of those is missing.

const { test, expect } = require('bun:test');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'src', 'sign.sh');

function available() {
    try {
        execFileSync('ssh-keygen', ['-?'], { stdio: 'ignore' });
    } catch (err) {
        if (err.code === 'ENOENT') return false;
    }

    try {
        execFileSync('sh', ['-c', 'true'], { stdio: 'ignore' });
        const [major, minor] = execFileSync('git', ['--version'], { encoding: 'utf8' })
            .match(/(\d+)\.(\d+)/)
            .slice(1)
            .map(Number);
        return major > 2 || (major === 2 && minor >= 34);
    } catch {
        return false;
    }
}

function git(dir, args, env) {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
}

function commit(dir, name, day) {
    const date = `2024-01-${String(day).padStart(2, '0')}T12:00:00+05:30`;

    fs.writeFileSync(path.join(dir, `${name}.txt`), `${name}\n`);
    git(dir, ['add', '.']);
    git(dir, ['commit', '-q', '-m', `${name}\n\nbody of ${name}`], {
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
        GIT_AUTHOR_NAME: 'Original Author',
        GIT_AUTHOR_EMAIL: 'author@example.com',
    });
    return git(dir, ['rev-parse', 'HEAD']).trim();
}

const raw = (dir, sha) => git(dir, ['cat-file', 'commit', sha]);
const field = (dir, sha, format) => git(dir, ['log', '-1', `--format=${format}`, sha]).trim();

test.skipIf(!available())('sign.sh signs the rewritten commits and changes nothing else about them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-sign-'));

    git(dir, ['init', '-q', '-b', 'main']);
    git(dir, ['config', 'user.email', 'signer@example.com']);
    git(dir, ['config', 'user.name', 'Signer']);

    // "shared" stands for what the remote already has. Everything after it, a side
    // branch and its merge included, is the rewritten part.
    const shared = commit(dir, 'shared', 1);
    git(dir, ['checkout', '-q', '-b', 'side']);
    const side = commit(dir, 'side', 2);
    git(dir, ['checkout', '-q', 'main']);
    const second = commit(dir, 'second', 3);
    git(dir, ['merge', '-q', '--no-ff', '-m', 'merge side', 'side']);
    const merge = git(dir, ['rev-parse', 'HEAD']).trim();

    const key = path.join(dir, '..', `${path.basename(dir)}-key`);
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]);
    git(dir, ['config', 'gpg.format', 'ssh']);
    git(dir, ['config', 'user.signingkey', `${key}.pub`]);

    const out = execFileSync('sh', [SCRIPT, 'main', shared], { cwd: dir, encoding: 'utf8' });
    const signed = git(dir, ['rev-parse', 'main']).trim();

    expect(out).toContain('Signed 3 commits');
    expect(signed).not.toBe(merge);

    // The shared commit is still the same object, so the push only replaces what
    // GitReady already rewrote.
    expect(git(dir, ['rev-list', signed]).trim().split('\n')).toContain(shared);

    const signedBySubject = Object.fromEntries(
        git(dir, ['rev-list', signed, '--not', shared])
            .trim()
            .split('\n')
            .map((sha) => [field(dir, sha, '%s'), sha]),
    );

    for (const [subject, original] of [['side', side], ['second', second], ['merge side', merge]]) {
        const sha = signedBySubject[subject];

        expect(raw(dir, sha)).toContain('gpgsig -----BEGIN SSH SIGNATURE-----');
        expect(field(dir, sha, '%T')).toBe(field(dir, original, '%T'));
        expect(field(dir, sha, '%an <%ae> %aI')).toBe(field(dir, original, '%an <%ae> %aI'));
        expect(field(dir, sha, '%cI')).toBe(field(dir, original, '%cI'));
        expect(field(dir, sha, '%cn <%ce>')).toBe('Signer <signer@example.com>');
        // Everything after the header's blank line is the message, byte for byte.
        expect(raw(dir, sha).split('\n\n').slice(1).join('\n\n')).toBe(
            raw(dir, original).split('\n\n').slice(1).join('\n\n'),
        );
    }

    // The merge still joins the two lines, now through their signed replacements.
    expect(field(dir, signedBySubject['merge side'], '%P').split(' ').sort()).toEqual(
        [signedBySubject.second, signedBySubject.side].sort(),
    );

    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(key, { force: true });
    fs.rmSync(`${key}.pub`, { force: true });
}, 30000);

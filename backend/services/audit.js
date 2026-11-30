// Pure checks over the commit list and the user's identity, ranked by impact. Checks
// that need each commit's timezone offset are left out: REST returns UTC only.

// The audit and the commit list the screen renders cover the same commits.
const WINDOW = 100;

// Words that say nothing about what changed. A subject is vague when every word in it
// is one of these, so "more stuff" and "fixed bug" are caught while "fix: handle empty
// input" and "Update README.md" are not: each carries a word from outside the list.
const FILLER = new Set(
    `wip fix fixes fixed fixing bugfix bugfixes bug bugs again more some small minor
    stuff things misc tweak tweaks tweaked update updates updated change changes changed
    typo typos oops temp tmp test tests asdf foo bar final finally done working works
    cleanup refactor it this`.split(/\s+/),
);

function isVague(text) {
    // Letters of any script, so a subject in Chinese or French is not read as empty.
    return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((w) => FILLER.has(w));
}

// What GitHub's web editor writes when you edit a file in the browser.
const WEB_EDITOR = /^(Update|Create|Delete|Add|Rename) [^\s]+$/;

// conventionalcommits.org: type(optional scope)!: description
const CONVENTIONAL = /^[a-z]+(\([^)]+\))?!?: .+/;

function subject(commit) {
    return commit.commit.message.split('\n')[0].trim();
}

function count(n, verb) {
    const [one, many] = verb.split('/');
    return `${n} commit${n === 1 ? '' : 's'} ${n === 1 ? one : many}`;
}

function finding(id, title, detail, shas, severity) {
    return { id, title, detail, severity, shas, count: shas.length };
}

const NOREPLY = '@users.noreply.github.com';

function authorEmail(commit) {
    return commit.commit.author.email.toLowerCase();
}

/** GitHub's private address: `<login>@` or `<id>+<login>@users.noreply.github.com`. */
function isMyNoreply(email, login) {
    if (!email.endsWith(NOREPLY) || !login) return false;

    const local = email.slice(0, -NOREPLY.length);
    const name = login.toLowerCase();

    return local.replace(/^\d+\+/, '') === name;
}

// The user's own commits, so a collaborator or bot is never flagged. GitHub's account
// link decides when present. An unlinked commit is the user's unless it carries
// another account's noreply address.
function mine(commits, { githubId, login }) {
    const id = githubId == null ? null : String(githubId);

    return commits.filter((commit) => {
        if (commit.author?.id != null) return String(commit.author.id) === id;

        const email = authorEmail(commit);
        return !email.endsWith(NOREPLY) || isMyNoreply(email, login);
    });
}

function unlinkedEmails(commits, { emails = [], login }) {
    if (!emails.length) return null;

    const verified = new Set(emails);
    const offenders = commits.filter(
        (commit) => !verified.has(authorEmail(commit)) && !isMyNoreply(authorEmail(commit), login),
    );

    if (!offenders.length) return null;

    const addresses = [...new Set(offenders.map((c) => c.commit.author.email))];
    const plural = addresses.length === 1 ? 'is not an address' : 'are not addresses';

    return finding(
        'unlinked-email',
        `${count(offenders.length, 'is/are')} not counting toward your contributions`,
        `They were authored as ${addresses.join(', ')}, which ${plural} verified on your account. Verify the address at GitHub, or rewrite these commits to one you already have.`,
        offenders.map((c) => c.sha),
        // Highest impact and least known: the work is done, it just does not count.
        1,
    );
}

function vagueMessages(commits) {
    const offenders = commits.filter((commit) => isVague(subject(commit)));

    if (!offenders.length) return null;

    const words = [...new Set(offenders.map((c) => subject(c).toLowerCase()))].slice(0, 3);

    return finding(
        'vague-message',
        `${count(offenders.length, 'says/say')} ${words.map((w) => '"' + w + '"').join(', ')}`,
        'A reader cannot tell what changed without opening the diff. These are the ones worth rewriting first.',
        offenders.map((c) => c.sha),
        2,
    );
}

function webEditorDefaults(commits) {
    const offenders = commits.filter((commit) => WEB_EDITOR.test(subject(commit)));

    if (!offenders.length) return null;

    return finding(
        'web-editor-default',
        `${count(offenders.length, 'keeps/keep')} GitHub's default message`,
        `A message like "${subject(offenders[0])}" is what the web editor writes when you save a file in the browser. It names the file, not the change.`,
        offenders.map((c) => c.sha),
        3,
    );
}

function inconsistentNames(commits) {
    const tally = new Map();
    for (const commit of commits) {
        const name = commit.commit.author.name;
        tally.set(name, (tally.get(name) ?? 0) + 1);
    }

    if (tally.size < 2) return null;

    // Ties go to the newest commit's name, since a Map keeps first-seen order.
    const [usual] = [...tally].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
    const offenders = commits.filter((commit) => commit.commit.author.name !== usual);

    return finding(
        'inconsistent-name',
        `You appear as ${[...tally.keys()].map((n) => '"' + n + '"').join(', ')}`,
        'Same person, several names. It reads as several contributors, both in the log and in the contributor list.',
        offenders.map((c) => c.sha),
        4,
    );
}

// Runs of consecutive commits with the same subject.
function repeatedChains(commits) {
    const chains = [];
    let run = [commits[0]];

    for (let i = 1; i < commits.length; i += 1) {
        if (subject(commits[i]).toLowerCase() === subject(run[0]).toLowerCase()) {
            run.push(commits[i]);
            continue;
        }

        if (run.length >= 3) chains.push(run);
        run = [commits[i]];
    }

    if (run.length >= 3) chains.push(run);
    if (!chains.length) return null;

    const shas = chains.flat().map((c) => c.sha);

    return finding(
        'repeated-chain',
        `${shas.length} consecutive commits repeat the same message`,
        `"${subject(chains[0][0])}" appears ${chains[0].length} times in a row, which reads as one change that took several tries. Squash them into the newest one, or give each its own message.`,
        shas,
        5,
    );
}

function noConvention(commits) {
    const offenders = commits.filter((commit) => !CONVENTIONAL.test(subject(commit)));

    // Only worth raising when it is the whole history rather than a few stragglers.
    if (offenders.length < commits.length * 0.8) return null;

    return finding(
        'no-convention',
        'Messages do not follow a convention',
        'Conventional Commits (feat:, fix:, docs:) make a log skimmable, and most teams expect them. This one is taste rather than damage, so it sits last.',
        offenders.map((c) => c.sha),
        6,
    );
}

// `me` is { githubId, login, emails }, with emails lowercased and verified.
function audit(commits, me = {}) {
    const window = commits.slice(0, WINDOW);

    if (!window.length) return { window: 0, findings: [] };

    const own = mine(window, me);

    const findings = [
        unlinkedEmails(own, me),
        vagueMessages(window),
        webEditorDefaults(window),
        inconsistentNames(own),
        repeatedChains(window),
        noConvention(window),
    ]
        .filter(Boolean)
        .sort((a, b) => a.severity - b.severity);

    return { window: window.length, findings };
}

module.exports = { audit, WINDOW };

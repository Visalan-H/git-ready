/**
 * The audit: what is wrong with a commit history, ranked by impact.
 *
 * Every check here is a pure function of the commit list plus the signed-in account's
 * identity, so this module does no I/O and is the one part of the rewrite path that can
 * be reasoned about without a network or a clone.
 *
 * Two checks from the design are missing on purpose. Off-hours clustering and the
 * timezone anomaly both need each commit's original UTC offset, and REST normalizes
 * every date to UTC before it reaches us (PRD 9). They need the clone, so they belong
 * with a deep scan rather than here, where they would silently measure nothing.
 */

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

/** First line only. The body can be as long as it likes; the subject is the problem. */
function subject(commit) {
    return commit.commit.message.split('\n')[0].trim();
}

/** "1 commit is" / "12 commits are", because a finding that says "1 commits" reads
 * as a bug in the tool and costs it trust it needs for the force-push screen. */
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

/**
 * The commits that belong to the signed-in user, so a collaborator's or a bot's commits
 * are never flagged as the user's own mistakes.
 *
 * GitHub's own link between commit and account decides first. Only a commit with no
 * linked account falls back to its email, then to a name the user is known by.
 */
function mine(commits, { githubId, login, emails = [] }) {
    const id = githubId == null ? null : String(githubId);
    const verified = new Set(emails);
    const linked = (commit) => commit.author?.id != null;

    const names = new Set(login ? [login] : []);
    for (const commit of commits) {
        if (linked(commit) && String(commit.author.id) === id) names.add(commit.commit.author.name);
    }

    return commits.filter((commit) => {
        if (linked(commit)) return String(commit.author.id) === id;

        const email = authorEmail(commit);
        return verified.has(email) || isMyNoreply(email, login) || names.has(commit.commit.author.name);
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

/**
 * Runs of consecutive commits with the same subject, which is the fix, fix, fix again
 * shape.
 *
 * The design's stronger version compares each commit's changed files, but the commit
 * list endpoint does not return them. That needs one request per commit, so it belongs
 * with the deep scan.
 */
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

/**
 * @param commits        REST commit objects, newest first, as listCommits returns them.
 * @param me             { githubId, login, emails } of the signed-in user, emails being
 *                       the lowercased verified addresses on the account.
 * @returns { window, findings } with findings ranked by impact, not by count.
 */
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

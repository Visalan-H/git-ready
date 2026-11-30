import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);

test('the CSP hash matches the inline theme script in index.html', () => {
    const html = readFileSync(new URL('index.html', root), 'utf8');
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(inline).toHaveLength(1);
    // The browser hashes the script with LF endings, as Vercel builds from git.
    const script = inline[0].replaceAll('\r\n', '\n');
    const hash = createHash('sha256').update(script).digest('base64');

    const config = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
    const csp = config.headers[0].headers.find((h: { key: string }) => h.key === 'Content-Security-Policy').value;
    expect(csp).toContain(`'sha256-${hash}'`);
});

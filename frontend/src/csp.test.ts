import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildCsp } from '../vite.config';

const root = new URL('../', import.meta.url);

test('the CSP hash matches the inline theme script in index.html', () => {
    const html = readFileSync(new URL('index.html', root), 'utf8');
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(inline).toHaveLength(1);
    // The browser hashes the script with LF endings, as Vercel builds from git.
    const script = inline[0].replaceAll('\r\n', '\n');
    const hash = createHash('sha256').update(script).digest('base64');

    expect(buildCsp({})).toContain(`'sha256-${hash}'`);
});

test('connect-src follows the build env', () => {
    const csp = buildCsp({ VITE_API_URL: 'https://api-preview.example.com/', VITE_WORKER_URL: 'https://w.example.com' });
    expect(csp).toContain("connect-src 'self' https://api-preview.example.com https://w.example.com;");
    expect(buildCsp({})).toContain("connect-src 'self' https://api.gitready.visalan.me https://jobs.visalan.me;");
});

test('vercel.json keeps frame-ancestors and does not restrict script or connect', () => {
    const config = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
    const csp = config.headers[0].headers.find((h: { key: string }) => h.key === 'Content-Security-Policy').value;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('script-src');
    expect(csp).not.toContain('connect-src');
});

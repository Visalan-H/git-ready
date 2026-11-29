import { expect, test } from 'bun:test';
import { parseRepoPath, repoPath } from './route';

test('a repo path round trips', () => {
    expect(repoPath('octocat/gitready')).toBe('/r/octocat/gitready');
    expect(parseRepoPath('/r/octocat/gitready')).toBe('octocat/gitready');
    expect(parseRepoPath(repoPath('a.b/c_d-e'))).toBe('a.b/c_d-e');
});

test('a trailing slash still matches', () => {
    expect(parseRepoPath('/r/octocat/gitready/')).toBe('octocat/gitready');
});

test('other paths open no repo', () => {
    for (const path of ['/', '/r', '/r/octocat', '/r/octocat/gitready/extra', '/x/octocat/gitready', '/r//gitready']) {
        expect(parseRepoPath(path)).toBeNull();
    }
});

test('a broken escape opens no repo', () => {
    expect(parseRepoPath('/r/octocat/%E0%A4%A')).toBeNull();
});

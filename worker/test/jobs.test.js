// The in-memory job registry the event stream reads from. Pure, so no repo needed.

const { test, expect } = require('bun:test');
const jobs = require('../src/jobs');

test('a new job is running, unguessable, and findable by id', () => {
    const job = jobs.create();

    expect(job.status).toBe('running');
    expect(job.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(job.token).toMatch(/^[0-9a-f]{64}$/);
    expect(jobs.get(job.id)).toBe(job);
    expect(jobs.create().token).not.toBe(job.token);
});

test('a late subscriber gets every earlier event replayed, then the live ones', () => {
    const job = jobs.create();
    jobs.publish(job, 'progress', { phase: 'cloning' });

    const seen = [];
    jobs.subscribe(job, (event) => seen.push(event && event.type));
    jobs.publish(job, 'progress', { phase: 'pushing' });

    expect(seen).toEqual(['progress', 'progress']);
});

test('finishing sets the status, sends the terminal event, then closes every stream', () => {
    const job = jobs.create();
    const seen = [];
    jobs.subscribe(job, (event) => seen.push(event ? event.type : 'closed'));

    jobs.finish(job, 'done', { newHead: 'abc' });

    expect(job.status).toBe('done');
    expect(job.finishedAt).not.toBeNull();
    expect(seen).toEqual(['done', 'closed']);
    expect(job.events.at(-1)).toMatchObject({ type: 'done', newHead: 'abc' });
});

test('subscribing to a finished job replays it and closes at once', () => {
    const job = jobs.create();
    jobs.publish(job, 'progress', { phase: 'cloning' });
    jobs.finish(job, 'noop');

    const seen = [];
    jobs.subscribe(job, (event) => seen.push(event ? event.type : 'closed'));

    expect(seen).toEqual(['progress', 'noop', 'closed']);
});

test('an unsubscribed stream hears nothing more', () => {
    const job = jobs.create();
    const seen = [];
    const unsubscribe = jobs.subscribe(job, (event) => seen.push(event));

    unsubscribe();
    jobs.publish(job, 'progress', { phase: 'pushing' });

    expect(seen).toEqual([]);
});

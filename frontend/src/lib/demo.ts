export type MockMode = 'demo' | 'mock' | null;

export function mockMode(dev: boolean, search: string): MockMode {
    const params = new URLSearchParams(search);
    if (params.has('demo')) return 'demo';
    if (dev && params.has('mock')) return 'mock';
    return null;
}

export const isDemo =
    typeof window !== 'undefined' && mockMode(import.meta.env.DEV, window.location.search) === 'demo';

export function enterDemo() {
    window.location.href = `${window.location.pathname}?demo`;
}

export function exitDemo() {
    window.location.href = window.location.pathname;
}

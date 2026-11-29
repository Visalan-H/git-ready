export type MockMode = 'demo' | 'mock' | null;

export function mockMode(dev: boolean, search: string): MockMode {
    const params = new URLSearchParams(search);
    if (params.has('demo')) return 'demo';
    if (dev && params.has('mock')) return 'mock';
    return null;
}

export function pageMockMode(): MockMode {
    if (typeof window === 'undefined') return null;
    return mockMode(import.meta.env.DEV, window.location.search);
}

export const isDemo = pageMockMode() === 'demo';

export function enterDemo() {
    window.location.href = `${window.location.pathname}?demo`;
}

export function exitDemo() {
    window.location.href = window.location.pathname;
}

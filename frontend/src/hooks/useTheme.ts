import { useEffect, useState } from 'react';

export type Theme = 'dark' | 'light' | 'system';

const KEY = 'gitready-theme';

// Storage access throws when the browser blocks it (Safari private mode, strict
// cookie settings). The theme is a preference, so it falls back instead of crashing.
export function readTheme(): Theme {
    try {
        const saved = localStorage.getItem(KEY);
        if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
    } catch {
        // fall through to the default
    }
    return 'dark'; // Default to dark, the signature Linear / Ollama aesthetic
}

export function saveTheme(theme: Theme) {
    try {
        localStorage.setItem(KEY, theme);
    } catch {
        // the choice lasts for this visit only
    }
}

export function useTheme() {
    const [theme, setTheme] = useState<Theme>(readTheme);

    useEffect(() => {
        const root = document.documentElement;

        function applyTheme(resolved: 'dark' | 'light') {
            if (resolved === 'dark') {
                root.classList.add('dark');
                root.style.colorScheme = 'dark';
            } else {
                root.classList.remove('dark');
                root.style.colorScheme = 'light';
            }
        }

        if (theme === 'system') {
            const media = window.matchMedia('(prefers-color-scheme: dark)');
            applyTheme(media.matches ? 'dark' : 'light');

            const listener = (e: MediaQueryListEvent) => applyTheme(e.matches ? 'dark' : 'light');
            media.addEventListener('change', listener);
            return () => media.removeEventListener('change', listener);
        } else {
            applyTheme(theme);
        }

        saveTheme(theme);
    }, [theme]);

    return { theme, setTheme };
}

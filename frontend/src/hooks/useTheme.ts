import { useEffect, useState } from 'react';

export type Theme = 'dark' | 'light' | 'system';

export function useTheme() {
    const [theme, setTheme] = useState<Theme>(() => {
        const saved = localStorage.getItem('gitready-theme');
        if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
        return 'dark'; // Default to dark, the signature Linear / Ollama aesthetic
    });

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

        localStorage.setItem('gitready-theme', theme);
    }, [theme]);

    return { theme, setTheme };
}

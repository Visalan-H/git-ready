import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { buttonClasses } from './button-classes';

function resolvedDark(theme: string): boolean {
    if (theme === 'system') return window.matchMedia('(prefers-color-scheme: dark)').matches;
    return theme === 'dark';
}

export function ThemeToggle() {
    const { theme, setTheme } = useTheme();
    const [switching, setSwitching] = useState(false);
    const dark = resolvedDark(theme);

    function toggle() {
        if (switching) return;
        const next = dark ? 'light' : 'dark';
        const root = document.documentElement;
        const apply = () => {
            root.classList.toggle('dark', next === 'dark');
            root.style.colorScheme = next;
            flushSync(() => setTheme(next));
        };

        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
        if (!document.startViewTransition) {
            root.classList.add('theme-fading');
            apply();
            window.setTimeout(() => root.classList.remove('theme-fading'), 650);
            return;
        }

        setSwitching(true);
        const transition = document.startViewTransition(apply);
        // A skipped transition rejects these, but the theme change has applied anyway.
        transition.ready.catch(() => {});
        transition.finished.catch(() => {}).finally(() => setSwitching(false));
    }

    return (
        <button
            type="button"
            onClick={toggle}
            data-busy={switching || undefined}
            className={buttonClasses({ variant: 'ghost', size: 'icon' })}
            title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
            {dark ? <Sun key="sun" className="motion-icon h-4 w-4" /> : <Moon key="moon" className="motion-icon h-4 w-4" />}
        </button>
    );
}

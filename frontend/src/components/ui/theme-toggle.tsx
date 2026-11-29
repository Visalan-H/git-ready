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
    const dark = resolvedDark(theme);

    function toggle() {
        const next = dark ? 'light' : 'dark';
        const swap = () => {
            const root = document.documentElement;
            root.classList.toggle('dark', next === 'dark');
            root.style.colorScheme = next;
            flushSync(() => setTheme(next));
        };
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!document.startViewTransition || still) swap();
        else document.startViewTransition(swap);
    }

    return (
        <button
            type="button"
            onClick={toggle}
            className={buttonClasses({ variant: 'ghost', size: 'icon' })}
            title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
            {dark ? <Sun key="sun" className="motion-icon h-4 w-4" /> : <Moon key="moon" className="motion-icon h-4 w-4" />}
        </button>
    );
}

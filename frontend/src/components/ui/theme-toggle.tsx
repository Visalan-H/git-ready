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

    return (
        <button
            type="button"
            onClick={() => setTheme(dark ? 'light' : 'dark')}
            className={buttonClasses({ variant: 'ghost', size: 'icon' })}
            title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
    );
}

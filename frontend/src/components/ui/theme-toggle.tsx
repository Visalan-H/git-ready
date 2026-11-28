import { useTheme } from '../../hooks/useTheme';

export function ThemeToggle() {
    const { theme, setTheme } = useTheme();

    const nextTheme = theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark';
    const glyph = theme === 'dark' ? '☾' : theme === 'light' ? '☼' : '◐';

    return (
        <button
            type="button"
            onClick={() => setTheme(nextTheme)}
            className="flex items-center justify-center h-8 px-2.5 rounded-md text-xs font-mono text-mute hover:text-fg hover:bg-surface-2 border border-line transition-all active:scale-95 cursor-pointer gap-1.5"
            title={`Theme: ${theme}. Click to cycle.`}
            aria-label="Toggle theme"
        >
            <span className="text-sm leading-none">{glyph}</span>
            <span className="capitalize text-[11px]">{theme}</span>
        </button>
    );
}

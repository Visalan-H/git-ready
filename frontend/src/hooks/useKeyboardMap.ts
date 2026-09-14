import { useEffect, useRef, useState } from 'react';
import type { Commit } from '../lib/github';

function isEditable(el: Element | null): boolean {
    if (!el) return false;
    return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
}

/**
 * The list-navigation shortcuts for the commit window: j/k and the arrow keys move a
 * focus highlight over `commits`, e focuses the highlighted commit's message field, s
 * requests a suggestion for it, and ? toggles the cheatsheet. Escape closes the
 * cheatsheet, or otherwise blurs a focused field back to list navigation.
 *
 * Every key but Escape is a no-op while document.activeElement is an input, textarea,
 * or contenteditable, so typing a message is never intercepted. All shortcuts,
 * including Escape, are also inert while `disabled` (a job is running), matching the
 * rest of the UI.
 *
 * commits/disabled/callbacks are read from refs rather than captured in the effect's
 * dependency array, so the window listener is attached once for the component's life
 * instead of on every render.
 */
export function useKeyboardMap({
    commits,
    disabled,
    onFocusMessage,
    onSuggest,
}: {
    commits: Commit[];
    disabled: boolean;
    onFocusMessage: (sha: string) => void;
    onSuggest: (sha: string) => void;
}) {
    const [focusedSha, setFocusedSha] = useState<string | null>(null);
    const [showHelp, setShowHelp] = useState(false);

    const commitsRef = useRef(commits);
    commitsRef.current = commits;
    const disabledRef = useRef(disabled);
    disabledRef.current = disabled;
    const focusedShaRef = useRef(focusedSha);
    focusedShaRef.current = focusedSha;
    const showHelpRef = useRef(showHelp);
    showHelpRef.current = showHelp;
    const onFocusMessageRef = useRef(onFocusMessage);
    onFocusMessageRef.current = onFocusMessage;
    const onSuggestRef = useRef(onSuggest);
    onSuggestRef.current = onSuggest;

    useEffect(() => {
        function move(delta: number) {
            const list = commitsRef.current;
            if (!list.length) return;

            const index = focusedShaRef.current
                ? list.findIndex((c) => c.sha === focusedShaRef.current)
                : -1;
            const next =
                index === -1 ? (delta > 0 ? 0 : list.length - 1) : Math.min(Math.max(index + delta, 0), list.length - 1);

            setFocusedSha(list[next].sha);
        }

        function onKeyDown(e: KeyboardEvent) {
            if (disabledRef.current) return;

            if (e.key === 'Escape') {
                if (showHelpRef.current) {
                    setShowHelp(false);
                } else if (isEditable(document.activeElement)) {
                    (document.activeElement as HTMLElement).blur();
                }
                return;
            }

            if (isEditable(document.activeElement)) return;

            switch (e.key) {
                case 'j':
                case 'ArrowDown':
                    e.preventDefault();
                    move(1);
                    break;
                case 'k':
                case 'ArrowUp':
                    e.preventDefault();
                    move(-1);
                    break;
                case 'e':
                    if (focusedShaRef.current) onFocusMessageRef.current(focusedShaRef.current);
                    break;
                case 's':
                    if (focusedShaRef.current) onSuggestRef.current(focusedShaRef.current);
                    break;
                case '?':
                    setShowHelp((v) => !v);
                    break;
            }
        }

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    return { focusedSha, showHelp, setShowHelp };
}

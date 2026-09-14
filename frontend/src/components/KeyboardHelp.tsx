const shortcuts: [string, string][] = [
    ['j / k, ↓ / ↑', 'move the focus highlight'],
    ['e', 'edit the focused message'],
    ['s', 'suggest a message for it'],
    ['Esc', 'close this, or leave a field'],
    ['?', 'toggle this cheatsheet'],
];

/** The shortcut cheatsheet, toggled by `?`. A plain fixed overlay rather than a
 * library dialog, since Escape and the backdrop click are all it needs. */
export function KeyboardHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Keyboard shortcuts"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded bg-white border border-gray-200 shadow-lg p-4 flex flex-col gap-3"
            >
                <div className="flex items-baseline justify-between">
                    <h2 className="font-medium text-gray-900">Keyboard shortcuts</h2>
                    <button type="button" onClick={onClose} className="text-sm text-gray-500 underline">
                        Close
                    </button>
                </div>

                <dl className="flex flex-col gap-1.5 text-sm">
                    {shortcuts.map(([key, desc]) => (
                        <div key={key} className="flex items-center gap-3">
                            <dt className="shrink-0 w-28 font-mono text-gray-700">{key}</dt>
                            <dd className="text-gray-500">{desc}</dd>
                        </div>
                    ))}
                </dl>
            </div>
        </div>
    );
}

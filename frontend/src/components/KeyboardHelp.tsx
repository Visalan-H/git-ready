import { Modal } from './ui/modal';
import { Kbd } from './ui/kbd';
import { Keyboard } from 'lucide-react';

const shortcuts: { key: string; desc: string; category: string }[] = [
    { key: 'j / k', desc: 'Navigate commit highlight down / up', category: 'Navigation' },
    { key: '↓ / ↑', desc: 'Alternative commit navigation', category: 'Navigation' },
    { key: 'e', desc: 'Focus inline commit message editor', category: 'Editing' },
    { key: 's', desc: 'Request AI suggestion for focused commit', category: 'Editing' },
    { key: '?', desc: 'Toggle this keyboard shortcut guide', category: 'General' },
    { key: 'Esc', desc: 'Dismiss cheatsheet or leave input focus', category: 'General' },
];

export function KeyboardHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
    return (
        <Modal
            open={open}
            onClose={onClose}
            maxWidth="md"
            title={
                <div className="flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-ink-mute dark:text-on-dark-mute" />
                    <span>Keyboard Shortcuts</span>
                </div>
            }
            description="Keyboard shortcuts for commit editing."
        >
            <div className="flex flex-col gap-4 py-1">
                <div className="rounded-lg border border-hairline dark:border-hairline-dark bg-canvas-soft/50 dark:bg-primary-deep p-3 divide-y divide-hairline/60 dark:divide-hairline-dark/60">
                    {shortcuts.map(({ key, desc }) => (
                        <div key={key} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                            <span className="text-xs text-ink-mute dark:text-on-dark-mute font-medium">{desc}</span>
                            <div className="flex items-center gap-1 shrink-0">
                                {key.split(' / ').map((part) => (
                                    <Kbd key={part}>{part}</Kbd>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="text-[11px] text-ink-faint dark:text-on-dark-faint font-mono text-center">
                    Shortcuts are disabled while typing inside commit message fields.
                </div>
            </div>
        </Modal>
    );
}

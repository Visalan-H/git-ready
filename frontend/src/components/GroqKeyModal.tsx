import { useState } from 'react';
import { deleteGroqKey, saveGroqKey } from '../lib/auth';
import { apiError } from '../lib/github';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Modal } from './ui/modal';
import { Toast } from './ui/toast';

/** Paste, replace or remove the user's own Groq key. The key goes to the server once and never comes back. */
export function GroqKeyModal({
    open,
    onClose,
    hasKey,
    onChange,
}: {
    open: boolean;
    onClose: () => void;
    hasKey: boolean;
    onChange: (hasKey: boolean) => void;
}) {
    const [key, setKey] = useState('');
    const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    function close() {
        setKey('');
        setError(null);
        onClose();
    }

    async function save(e: React.FormEvent) {
        e.preventDefault();
        setBusy('save');
        setError(null);
        try {
            await saveGroqKey(key.trim());
            onChange(true);
            setToast('Groq key saved');
            close();
        } catch (err) {
            setError(apiError(err));
        } finally {
            setBusy(null);
        }
    }

    async function remove() {
        setBusy('remove');
        setError(null);
        try {
            await deleteGroqKey();
            onChange(false);
            setToast('Groq key removed');
            close();
        } catch (err) {
            setError(apiError(err));
        } finally {
            setBusy(null);
        }
    }

    return (
        <>
            {toast && <Toast message={toast} onDismiss={() => setToast(null)} durationMs={3000} />}
            <Modal
                open={open}
                onClose={close}
                title="Groq key"
                description={
                    hasKey
                        ? 'Suggested commit messages now run on your own key.'
                        : 'Groq runs the AI that suggests commit messages. Without a key you get 3 a day.'
                }
            >
                <form onSubmit={save} className="flex flex-col gap-3">
                    <p className="text-xs leading-relaxed text-mute">
                        Get a free key at{' '}
                        <a
                            href="https://console.groq.com/keys"
                            target="_blank"
                            rel="noreferrer"
                            className="text-acc-txt underline hover:text-text"
                        >
                            console.groq.com/keys
                        </a>
                        . We check it with Groq, store it encrypted, and never show it again.
                    </p>
                    <label className="flex flex-col gap-1.5 text-xs text-mute">
                        {hasKey ? 'Replace key' : 'Your key'}
                        <Input
                            type="password"
                            isMono
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="gsk_..."
                            value={key}
                            onChange={(e) => setKey(e.target.value)}
                            data-autofocus
                        />
                    </label>
                    {error && (
                        <p role="alert" className="text-xs text-bad">
                            {error}
                        </p>
                    )}
                    <div className="flex items-center gap-2">
                        {hasKey && (
                            <Button type="button" variant="ghost" size="sm" onClick={() => void remove()} isLoading={busy === 'remove'} disabled={busy !== null}>
                                Remove key
                            </Button>
                        )}
                        <Button type="submit" size="sm" isLoading={busy === 'save'} disabled={busy !== null || !key.trim()} className="ml-auto">
                            {busy === 'save' ? 'Checking' : 'Save key'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </>
    );
}

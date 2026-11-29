const MESSAGES: Record<string, string> = {
    cancelled: 'Sign-in was cancelled.',
    state: 'Sign-in expired. Try again.',
    github: "GitHub didn't answer. Try again.",
};

/** Fixed text for the ?error= code the login callback sends. The raw query text never reaches the page. */
export function loginErrorMessage(code: string | null): string | null {
    if (code === null) return null;
    return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : 'Sign-in failed. Try again.';
}

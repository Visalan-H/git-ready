// The shared frontend modules read Vite's import.meta.env, which the CLI never sets.
interface ImportMetaEnv {
    readonly DEV: boolean;
}

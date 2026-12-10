export interface Context {
    env: Record<string, string | undefined>;
    platform: string;
    homedir: string;
    hostname: string;
    stdout(text: string): void;
    stderr(text: string): void;
    sleep(ms: number): Promise<void>;
    openBrowser(url: string): void;
}

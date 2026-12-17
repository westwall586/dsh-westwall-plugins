export type LaunchUrlCheck = {
    ok: true;
    url: string;
    token: string;
} | {
    ok: false;
    reason: string;
};
/** Validate the URL printed by `dsh web:` before it is written or returned. */
export declare function checkLaunchUrl(raw: string, expectedPort: number): LaunchUrlCheck;

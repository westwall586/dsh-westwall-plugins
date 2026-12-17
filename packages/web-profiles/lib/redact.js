const TOKEN_QUERY = /([?&]token=)[^\s&#]*/gi;
const BULLETS = '••••';
/** Replace every launch token in a text line with the documented placeholder. */
export function redactText(text, secrets = new Set()) {
    let out = text.replace(TOKEN_QUERY, `$1${BULLETS}`);
    for (const secret of secrets) {
        if (secret.length >= 4)
            out = out.split(secret).join(BULLETS);
    }
    return out;
}
//# sourceMappingURL=redact.js.map
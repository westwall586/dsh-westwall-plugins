import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { PROFILE_TEMPLATES } from '@deepseek-ai/dsh-official-bundles';
import { isSafeExistingName } from "./validate.js";
export const WEB_PROFILE_BUNDLE = '@deepseek-ai/dsh-web-app';
export function builtinWebNames(templates = PROFILE_TEMPLATES) {
    const names = new Set();
    for (const [name, template] of Object.entries(templates)) {
        if (name !== 'desktop' && template.bundles.includes(WEB_PROFILE_BUNDLE))
            names.add(name);
    }
    return names;
}
export function reservedProfileNames(templates = PROFILE_TEMPLATES) {
    const names = new Set(['desktop']);
    for (const name of Object.keys(templates))
        names.add(name.toLowerCase());
    return names;
}
/** Names of every profile directory, including non-Web profiles, for collision checks. */
export async function listExistingProfileNames(profilesDir) {
    let entries;
    try {
        entries = await readdir(profilesDir, { withFileTypes: true });
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return [];
        throw error;
    }
    return entries.filter(entry => entry.isDirectory() || entry.isSymbolicLink()).map(entry => entry.name);
}
async function isDirectory(path) {
    try {
        return (await stat(path)).isDirectory();
    }
    catch {
        return false;
    }
}
/** Read one profile's manifest and report whether it selects the official Web app. */
export async function isWebProfileDirectory(dir) {
    if (!await isDirectory(dir))
        return false;
    let text;
    try {
        text = await readFile(join(dir, 'package.json'), 'utf8');
    }
    catch {
        return false;
    }
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch {
        return false;
    }
    if (typeof raw !== 'object' || raw === null)
        return false;
    const dsh = raw.dsh;
    if (typeof dsh !== 'object' || dsh === null)
        return false;
    const profile = dsh.profile;
    if (typeof profile !== 'object' || profile === null)
        return false;
    const bundles = profile.bundles;
    return Array.isArray(bundles) && bundles.includes(WEB_PROFILE_BUNDLE);
}
/** Every manageable Web profile under the profiles root, in display order. */
export async function discoverWebProfiles(profilesDir, options = {}) {
    const builtin = builtinWebNames(options.templates);
    let entries;
    try {
        entries = await readdir(profilesDir, { withFileTypes: true });
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return [];
        throw error;
    }
    const profiles = [];
    for (const entry of entries) {
        if (!entry.isDirectory() && !entry.isSymbolicLink())
            continue;
        const name = entry.name;
        if (!isSafeExistingName(name))
            continue;
        const dir = join(profilesDir, name);
        if (!await isWebProfileDirectory(dir))
            continue;
        profiles.push({ name, dir, builtin: builtin.has(name) });
    }
    profiles.sort((left, right) => {
        if (left.builtin !== right.builtin)
            return left.builtin ? -1 : 1;
        return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
    });
    return profiles;
}
//# sourceMappingURL=discovery.js.map
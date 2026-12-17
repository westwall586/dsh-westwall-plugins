import { chmod, copyFile, lstat, mkdir, readdir, readlink, realpath, symlink, } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
function isInside(root, candidate) {
    const rel = relative(root, candidate);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}
/** Whether one absolute path equals or contains the other. */
export function pathsOverlap(left, right) {
    const a = resolve(left);
    const b = resolve(right);
    return isInside(a, b) || isInside(b, a);
}
/** Resolve symlinks in the deepest existing ancestor; a missing suffix is kept literally. */
export async function canonicalizePath(path) {
    let current = resolve(path);
    const suffix = [];
    for (;;) {
        try {
            const real = await realpath(current);
            return suffix.length === 0 ? real : join(real, ...suffix.reverse());
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
            const parent = dirname(current);
            if (parent === current)
                return resolve(path);
            suffix.push(basename(current));
            current = parent;
        }
    }
}
/**
 * Copy a profile definition directory. Symlinks that point inside the profile
 * are re-rooted to the copy; links to external checkouts keep their resolved
 * absolute target so installed `link:` plugins stay reachable.
 */
export async function copyProfileDefinition(sourceDir, targetDir) {
    const source = await realpath(resolve(sourceDir));
    const target = resolve(targetDir);
    await mkdir(target, { recursive: true, mode: 0o700 });
    await copyDirectory(source, target, source, target);
}
async function copyDirectory(sourceDir, targetDir, sourceRoot, targetRoot) {
    for (const entry of await readdir(sourceDir, { withFileTypes: true })) {
        const source = join(sourceDir, entry.name);
        const target = join(targetDir, entry.name);
        if (entry.isSymbolicLink()) {
            const text = await readlink(source);
            const resolved = await canonicalizePath(resolve(dirname(source), text));
            const linkTarget = isInside(sourceRoot, resolved)
                ? relative(dirname(target), join(targetRoot, relative(sourceRoot, resolved)))
                : resolved;
            await symlink(linkTarget === '' ? '.' : linkTarget, target);
            continue;
        }
        if (entry.isDirectory()) {
            const mode = (await lstat(source)).mode & 0o777;
            await mkdir(target, { mode });
            await chmod(target, mode).catch(() => { });
            await copyDirectory(source, target, sourceRoot, targetRoot);
            continue;
        }
        if (entry.isFile()) {
            await copyFile(source, target);
            const mode = (await lstat(source)).mode & 0o777;
            await chmod(target, mode).catch(() => { });
        }
    }
}
//# sourceMappingURL=dsh-home.js.map
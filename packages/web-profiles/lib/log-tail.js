import { open } from 'node:fs/promises';
/** Read at most the newest `maxLines` lines without loading a large log into memory. */
export async function readTailLines(path, maxLines = 200, maxBytes = 256 * 1024) {
    let handle;
    try {
        handle = await open(path, 'r');
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return [];
        throw error;
    }
    try {
        const info = await handle.stat();
        if (info.size === 0)
            return [];
        const start = Math.max(0, info.size - maxBytes);
        const length = info.size - start;
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, start);
        let text = buffer.toString('utf8');
        if (start > 0) {
            const newline = text.indexOf('\n');
            text = newline < 0 ? '' : text.slice(newline + 1);
        }
        let lines = text.split(/\r?\n/u);
        if (lines.length > 0 && lines[lines.length - 1] === '')
            lines.pop();
        if (lines.length > maxLines)
            lines = lines.slice(lines.length - maxLines);
        return lines;
    }
    finally {
        await handle.close();
    }
}
//# sourceMappingURL=log-tail.js.map
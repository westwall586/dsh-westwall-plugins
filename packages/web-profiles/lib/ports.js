import net from 'node:net';
/** Whether something accepts TCP connections on the loopback port. */
export function isPortListening(port, host = '127.0.0.1', timeoutMs = 300) {
    return new Promise((resolve) => {
        const socket = net.connect({ host, port });
        let settled = false;
        const finish = (listening) => {
            if (settled)
                return;
            settled = true;
            socket.destroy();
            resolve(listening);
        };
        socket.setTimeout(timeoutMs, () => finish(false));
        socket.once('connect', () => finish(true));
        socket.once('error', () => finish(false));
    });
}
/** Whether this process can bind the loopback port right now. */
export function isPortBindable(port, host = '127.0.0.1') {
    return new Promise((resolve) => {
        const server = net.createServer();
        let settled = false;
        const finish = (bound) => {
            if (settled)
                return;
            settled = true;
            resolve(bound);
        };
        server.once('error', () => finish(false));
        server.listen({ port, host, exclusive: true }, () => {
            server.close(() => finish(true));
        });
    });
}
/** Find the first free port at or above `start`, skipping configured ports. */
export async function findFreePort(options = {}) {
    const start = options.start ?? 3080;
    const reserved = options.reserved ?? new Set();
    const bindable = options.bindable ?? (port => isPortBindable(port));
    const limit = options.proposals ?? 512;
    for (let port = start; port <= 65535 && port < start + limit; port += 1) {
        if (reserved.has(port))
            continue;
        if (await bindable(port))
            return port;
    }
    for (let attempt = 0; attempt < 256; attempt += 1) {
        const port = start + Math.floor(Math.random() * (65536 - start));
        if (reserved.has(port))
            continue;
        if (await bindable(port))
            return port;
    }
    throw new Error('找不到空闲端口，请手动填写');
}
//# sourceMappingURL=ports.js.map
/** Whether something accepts TCP connections on the loopback port. */
export declare function isPortListening(port: number, host?: string, timeoutMs?: number): Promise<boolean>;
/** Whether this process can bind the loopback port right now. */
export declare function isPortBindable(port: number, host?: string): Promise<boolean>;
export interface FindPortOptions {
    start?: number;
    reserved?: ReadonlySet<number>;
    bindable?: (port: number) => Promise<boolean>;
    proposals?: number;
}
/** Find the first free port at or above `start`, skipping configured ports. */
export declare function findFreePort(options?: FindPortOptions): Promise<number>;

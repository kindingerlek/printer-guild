export function installBeads(): boolean;
export function leaveOutBuried(viewer: unknown, buried: Uint8Array): Promise<void>;
export function drawOnce(viewer: unknown, moving: boolean, change: () => void): void;
export function settle(viewer: unknown): void;

import type { Rough } from './layout';

export function installBeads(): boolean;
export function setCover(viewer: unknown, cover: Uint8Array[], rough?: Rough[]): Promise<void>;
export function drawOnce(viewer: unknown, moving: boolean, change: () => void, sliding?: boolean): void;
export function learned(): { pace: number; factor: number };
export function forget(): void;
export function settle(viewer: unknown): void;

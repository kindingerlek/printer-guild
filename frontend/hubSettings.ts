// Limits and how long things are kept, as the hub has them now.
export type HubSettings = {
  versionDays: number; // 0 keeps them for good
  notificationDays: number;
  sessionDays: number;
  uploadMb: number;
  requestMb: number;
};
const DEFAULTS: HubSettings = { versionDays: 30, notificationDays: 90, sessionDays: 30, uploadMb: 512, requestMb: 100 };

export const hubSettings = (): HubSettings => ({
  ...DEFAULTS,
  ...(typeof window !== 'undefined' && window.HubChrome?.snapshot().hub?.settings),
});

import { useEffect, useState } from 'react';
import { api } from './api';

// What waits for someone or needs attention, as far as the user may see it.
export type HubStatus = {
  queue?: { count: number; next: string | null };
  reviews?: number;
  overdue?: string[];
  diskFree?: number; // only when little is left
  spoolmanOffline?: boolean;
  slicing?: { id: string; name: string; printer: string }[];
};
export type Upload = { id: number; name: string; percent: number };

export function useHubStatus(userId: string | undefined, live: boolean): HubStatus {
  const [status, setStatus] = useState<HubStatus>({});
  useEffect(() => {
    if (!userId || !live) return setStatus({});
    let timer: ReturnType<typeof setTimeout> | undefined,
      latest = 0,
      stopped = false;
    const load = () => {
      const turn = ++latest;
      api<HubStatus>('/api/status')
        .then((next) => !stopped && turn === latest && setStatus(next))
        .catch(() => {}); // keeps what it shows; asks again in a minute
    };
    // One change can announce itself in more than one way.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 150);
    };
    load();
    const events = ['hub:status', 'hub:queue', 'hub:maintenance'];
    for (const name of events) window.addEventListener(name, soon);
    // Dates pass and disks fill up without an event.
    const poll = setInterval(load, 60000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(poll);
      for (const name of events) window.removeEventListener(name, soon);
    };
  }, [userId, live]);
  return status;
}

// Files on their way to the hub, whichever page sent them.
export function useUploads(): Upload[] {
  const [uploads, setUploads] = useState<Upload[]>([]);
  useEffect(() => {
    const update = (event: Event) => {
      const { id, name, percent } = (event as CustomEvent<Omit<Upload, 'percent'> & { percent: number | null }>).detail;
      setUploads((old) => {
        const rest = old.filter((upload) => upload.id !== id);
        if (percent === null) return rest;
        const next = { id, name, percent };
        return rest.length < old.length ? old.map((upload) => (upload.id === id ? next : upload)) : [...old, next];
      });
    };
    window.addEventListener('hub:upload', update);
    return () => window.removeEventListener('hub:upload', update);
  }, []);
  return uploads;
}

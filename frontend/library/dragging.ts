import type { DragEvent } from 'react';

// What is dragged within the library: files, and folders of the user's own.
export type Dragged = { ids?: string[]; folders?: string[] };
// `folder` is null for files left in no project.
export type Move = (what: Dragged, folder: string | null) => void;
const type = 'application/x-lib-item';
// Known while it lasts, as the browser only hands over the data at the drop.
let current: Dragged | null = null;

export const parentOf = (folder: string) => folder.split('/').slice(0, -1).join('/');
// A folder can't go inside itself, and is already in the one it's in.
export const canMoveTo = (what: Dragged | null, folder: string | null) =>
  !what?.folders?.length ||
  (folder !== null &&
    what.folders.every((path) => folder !== path && !folder.startsWith(`${path}/`)) &&
    (!!what.ids?.length || what.folders.some((path) => folder !== parentOf(path))));

export const dragSource = (what: Dragged | undefined) => ({
  draggable: !!what,
  onDragStart: (event: DragEvent<HTMLElement>) => {
    if (!what) return;
    current = what;
    event.dataTransfer.setData(type, JSON.stringify(what));
    event.dataTransfer.effectAllowed = 'move';
  },
  onDragEnd: () => {
    current = null;
  },
});

// Takes what is dragged; `folder` is undefined where nothing can go.
export const dropTarget = (folder: string | null | undefined, move: Move) => ({
  onDragOver: (event: DragEvent<HTMLElement>) => {
    if (folder === undefined || !event.dataTransfer.types.includes(type) || !canMoveTo(current, folder)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    event.currentTarget.classList.add('over');
  },
  onDragLeave: (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.classList.remove('over');
  },
  onDrop: (event: DragEvent<HTMLElement>) => {
    event.currentTarget.classList.remove('over');
    const data = event.dataTransfer.getData(type);
    if (folder === undefined || !data) return;
    event.preventDefault();
    const what = JSON.parse(data) as Dragged;
    if (canMoveTo(what, folder)) move(what, folder);
  },
});

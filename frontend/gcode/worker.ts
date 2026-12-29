// Downloads and reads G-code away from the page: the text is read as it arrives
// and never reaches the page, which only gets the lines.
import { createWorkerHandler, irTransferList } from '@chestnutlabs/gcode-parser';
import type {
  DoneMessage,
  ParseInputWire,
  WorkerRequest,
  WorkerResponse,
} from '../../node_modules/@chestnutlabs/gcode-parser/dist/protocol.js';
// The parser's own set of slicers and containers, which it doesn't export.
import { createBatteriesHandlerOptions } from '../../node_modules/@chestnutlabs/gcode-parser/dist/batteries.js';
import { findCover } from './cover';
import { layOut } from './layout';
import type { PreviewIR, Rough } from './layout';
import { findRough } from './rough';
import { keep, keptEtag, readKept } from './previewCache';
import type { Parts } from './previewCache';

export type Source = { url: string; name: string };
// Comes after the lines, as working it out takes a while: see cover.ts.
export type CoverMessage = { type: 'cover'; cover: Uint8Array[]; rough?: Rough[] };
const WORTH_KEEPING = 8e6; // bytes of G-code; smaller files are read in a moment
const TAIL = 16 * 1024;

const scope = self as unknown as {
  postMessage: (message: WorkerResponse | CoverMessage, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};
let download: AbortController | null = null;
let keepAs: { url: string; etag: string } | null = null;

const handle = createWorkerHandler((message, transfer) => {
  if (message.type !== 'done') return scope.postMessage(message, transfer);
  const { stats, metadata } = message;
  const ir = message.ir as PreviewIR;
  ir.layout = layOut(ir);
  // What the preview has no use for, or has in the layout already.
  ir.segments.e = ir.segments.feedrate = new Float32Array(0);
  ir.segments.srcByte = ir.segments.object = new Uint32Array(0);
  ir.sourceIndex = { byteOffsets: new Uint32Array(0), segmentIndices: new Uint32Array(0) };
  const copy = structuredClone(ir); // the page takes the original, which costs it nothing
  scope.postMessage(message, buffersOf(ir));
  let rough: Rough[] | undefined;
  const send = (cover: Uint8Array[]) => scope.postMessage({ type: 'cover', cover, rough });
  const cover = findCover(copy, copy.layout!, (buried) => {
    rough = findRough(copy, copy.layout!, buried);
    send(buried);
  });
  rough ??= findRough(copy, copy.layout!, cover);
  send(cover);
  if (!keepAs) return;
  const { layout: groups, ...rest } = copy;
  const { count, ...columns } = rest.segments;
  const bytes = buffersOf(copy).reduce((sum, buffer) => sum + buffer.byteLength, 0);
  void keep(keepAs.url, keepAs.etag, bytes, {
    ...columns,
    layout: { ...groups, cover, rough },
    rest: { ir: { ...rest, segments: { count } }, stats, metadata },
  });
}, createBatteriesHandlerOptions());

function buffersOf(ir: PreviewIR) {
  const { groups, ms, cover, rough } = ir.layout!;
  const views = [
    ms,
    ...(cover ?? []),
    ...(rough ?? []).flatMap(({ joined, marks }) => [joined, marks]),
    ...groups.flatMap(({ lines, joined }) => (joined ? [lines, joined] : [lines])),
  ];
  return [...new Set([...irTransferList(ir), ...views.map((view) => view.buffer as ArrayBuffer)])];
}

type Rest = Pick<DoneMessage, 'ir' | 'stats' | 'metadata'>;
function restore(parts: Parts, id: number, v: number) {
  const { rest, layout, ...columns } = parts;
  const { ir, stats, metadata } = rest as Rest;
  Object.assign(ir.segments, columns);
  Object.assign(ir, { layout });
  scope.postMessage({ v, type: 'done', id, ir, stats, metadata }, buffersOf(ir));
}

async function read(request: Extract<WorkerRequest, { type: 'parse' }>) {
  const { url, name } = request.input as unknown as Source;
  const { id, v } = request;
  const { signal } = (download = new AbortController());
  keepAs = null;
  const known = await keptEtag(url);
  const ask = (headers: Record<string, string>) =>
    fetch(`${url}${url.includes('?') ? '&' : '?'}compress=1`, { headers, signal, cache: 'no-store' });
  let response = await ask(known ? { 'If-None-Match': known } : {});
  if (response.status === 304) {
    const kept = await readKept(url);
    signal.throwIfAborted();
    if (kept) return restore(kept, id, v);
    response = await ask({});
  }
  if (!response.ok || !response.body) throw new Error('Could not load the file');
  const etag = response.headers.get('ETag');
  // The end of the file helps to tell the slicer, before the rest arrives. Only
  // text can be read in order, and only if the hub gives parts of the file.
  const size = Number(response.headers.get('X-File-Size'));
  const body = response.body;
  let input: unknown;
  if (size && /\.(gcode|gx)$/i.test(name)) {
    const tail = size > TAIL ? await fetch(url, { headers: { Range: `bytes=-${TAIL}` }, signal }) : null;
    const end = tail?.status === 206 ? await tail.text() : '';
    // Looks like a Blob to the parser, which reads its start from the stream.
    const [start, rest] = await peek(body);
    input = {
      size,
      stream: () => rest,
      slice: (from: number) => ({ text: async () => (from ? end : start) }),
    };
  } else input = await response.blob();
  signal.throwIfAborted();
  if (etag && size >= WORTH_KEEPING) keepAs = { url, etag };
  handle({ ...request, input: input as ParseInputWire, opts: { ...request.opts, partialPreview: false } });
}

// The first part of a stream as text, and the stream with it back in place.
async function peek(body: ReadableStream<Uint8Array>): Promise<[string, ReadableStream<Uint8Array>]> {
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  while (length < 64 * 1024) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    length += value.length;
  }
  const decoder = new TextDecoder();
  const start = parts.map((part) => decoder.decode(part, { stream: true })).join('');
  return [
    start.slice(0, 64 * 1024),
    new ReadableStream({
      async pull(controller) {
        const part = parts.shift();
        if (part) return controller.enqueue(part);
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: (reason) => reader.cancel(reason),
    }),
  ];
}

scope.onmessage = ({ data }) => {
  if (data.type === 'cancel') {
    download?.abort();
    return handle(data);
  }
  void read(data).catch((err: Error) => {
    const { v, id } = data;
    if (err.name === 'AbortError') scope.postMessage({ v, type: 'cancelled', id });
    else scope.postMessage({ v, type: 'error', id, error: { code: 'E_DOWNLOAD', message: err.message } });
  });
};

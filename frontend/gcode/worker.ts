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
import { findBuried } from './buried';
import { keep, keptEtag, readKept } from './previewCache';
import type { Parts } from './previewCache';

export type Source = { url: string; name: string };
// Comes after the lines, as working it out takes a while: see buried.ts.
export type BuriedMessage = { type: 'buried'; buried: Uint8Array };
const WORTH_KEEPING = 8e6; // bytes of G-code; smaller files are read in a moment
const TAIL = 16 * 1024;

const scope = self as unknown as {
  postMessage: (message: WorkerResponse | BuriedMessage, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};
let download: AbortController | null = null;
let keepAs: { url: string; etag: string } | null = null;

const handle = createWorkerHandler((message, transfer) => {
  if (message.type !== 'done') return scope.postMessage(message, transfer);
  const { ir, stats, metadata } = message;
  // Links back to the text and between objects, which the preview doesn't use.
  ir.segments.srcByte = new Uint32Array(0);
  ir.segments.object = new Uint32Array(0);
  ir.sourceIndex = { byteOffsets: new Uint32Array(0), segmentIndices: new Uint32Array(0) };
  scope.postMessage(message); // a copy: the lines are still needed here
  const buried = findBuried(ir);
  if (buried) scope.postMessage({ type: 'buried', buried });
  if (!keepAs) return;
  const { count, ...columns } = ir.segments;
  const bytes = irTransferList(ir).reduce((sum, buffer) => sum + buffer.byteLength, buried?.byteLength ?? 0);
  const rest = { ir: { ...ir, segments: { count } }, stats, metadata };
  void keep(keepAs.url, keepAs.etag, bytes, { ...columns, rest, ...(buried && { buried }) });
}, createBatteriesHandlerOptions());

type Rest = Pick<DoneMessage, 'ir' | 'stats' | 'metadata'>;
function restore(parts: Parts, id: number, v: number) {
  const { rest, buried, ...columns } = parts;
  const { ir, stats, metadata } = rest as Rest;
  Object.assign(ir.segments, columns);
  scope.postMessage({ v, type: 'done', id, ir, stats, metadata }, irTransferList(ir));
  if (buried) scope.postMessage({ type: 'buried', buried: buried as Uint8Array });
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

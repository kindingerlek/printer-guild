// Reads a multipart/form-data upload without holding the file in memory.
// `onFile(name, stream)` gets the first file while it arrives; the text fields
// around it are returned with its result: { fields, file }.
const { Readable } = require('node:stream');
const { finished } = require('node:stream/promises');

const HEADERS_MAX = 16 * 1024;
const FIELD_MAX = 64 * 1024;
const FIELDS_MAX = 50;

const bad = (message) => Object.assign(new Error(message), { status: 400 });

function boundaryOf(req) {
  const type = String(req.headers['content-type'] || '');
  const found = /^multipart\/form-data\s*;.*?\bboundary=(?:"([^"]{1,200})"|([^\s;]{1,200}))/i.exec(type);
  if (!found) throw bad('Expected a file upload');
  return found[1] || found[2];
}

function describePart(text) {
  const line = /^content-disposition:\s*form-data\s*;(.*)$/im.exec(text)?.[1] || '';
  const value = (key) => {
    const found = new RegExp(`(?:^|;)\\s*${key}="((?:[^"\\\\]|\\\\.)*)"`, 'i').exec(line);
    return found ? found[1].replace(/\\(["\\])/g, '$1').replace(/%22/g, '"') : null;
  };
  return { name: value('name') || '', filename: value('filename') };
}

async function readUploadForm(req, onFile) {
  const delimiter = Buffer.from(`\r\n--${boundaryOf(req)}`);
  const input = req.iterator({ destroyOnReturn: false });
  let buffer = Buffer.from('\r\n'); // the first boundary has no line break of its own
  async function more() {
    const { done, value } = await input.next();
    if (done) throw bad('The upload ended early');
    buffer = buffer.length ? Buffer.concat([buffer, value]) : value;
  }
  // Everything up to the next boundary, in pieces. The boundary is taken too.
  async function* body() {
    for (;;) {
      const end = buffer.indexOf(delimiter);
      if (end >= 0) {
        const last = buffer.subarray(0, end);
        buffer = buffer.subarray(end + delimiter.length);
        if (last.length) yield last;
        return;
      }
      // The end of what's here may be the start of a boundary.
      const safe = buffer.length - delimiter.length + 1;
      if (safe > 0) {
        const piece = buffer.subarray(0, safe);
        buffer = buffer.subarray(safe);
        yield piece;
      }
      await more();
    }
  }
  async function text(max) {
    const pieces = [];
    let size = 0;
    for await (const piece of body()) {
      size += piece.length;
      if (size > max) throw bad('The upload form is too large');
      pieces.push(piece);
    }
    return Buffer.concat(pieces).toString('utf8');
  }

  const fields = {};
  let file = null;
  await text(FIELD_MAX); // whatever comes before the first part
  for (let parts = 0; ; parts++) {
    while (buffer.length < 2) await more();
    if (buffer.subarray(0, 2).toString() === '--') break;
    if (parts >= FIELDS_MAX) throw bad('The upload form is too large');
    let end;
    while ((end = buffer.indexOf('\r\n\r\n')) < 0) {
      if (buffer.length > HEADERS_MAX) throw bad('The upload form is too large');
      await more();
    }
    const { name, filename } = describePart(buffer.subarray(0, end).toString('utf8'));
    buffer = buffer.subarray(end + 4);
    if (filename == null) {
      fields[name] = await text(FIELD_MAX);
    } else {
      if (file) throw bad('Send one file at a time');
      const stream = Readable.from(body(), { objectMode: false });
      try {
        file = { result: await onFile(filename, stream) };
      } catch (err) {
        // Read to the end, or the answer wouldn't get through.
        if (!stream.destroyed) {
          stream.resume();
          await finished(stream).catch(() => {});
        } else if (!req.readableEnded) {
          await input.return();
          req.resume();
        }
        throw err;
      }
    }
  }
  req.resume();
  if (!file) throw bad('The upload has no file');
  return { fields, file: file.result };
}

module.exports = { readUploadForm };

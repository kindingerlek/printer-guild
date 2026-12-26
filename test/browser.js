const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const chrome = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
].find((file) => file && fs.existsSync(file));

// Just enough of the DevTools protocol to avoid a browser automation dependency.
async function startBrowser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-chrome-'));
  const child = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--disable-gpu', '--enable-unsafe-swiftshader',
    ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let socket;
  const stop = async () => {
    const gone = child.exitCode != null || new Promise((resolve) => child.once('exit', resolve));
    // Closed by itself, Chrome first ends the helpers that still write to its folder.
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
    else child.kill();
    const late = setTimeout(() => child.kill('SIGKILL'), 5000);
    await gone;
    clearTimeout(late);
    // A Chrome helper can outlive it and hold these open, which would keep this process running.
    socket?.close();
    child.stderr.destroy();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const url = await new Promise((resolve, reject) => {
      let log = '';
      const timer = setTimeout(() => reject(new Error(`Chrome didn't start:\n${log}`)), 20000);
      child.once('error', reject);
      child.stderr.on('data', (data) => {
        log += data;
        const found = /DevTools listening on (\S+)/.exec(log);
        if (found) {
          clearTimeout(timer);
          resolve(found[1]);
        }
      });
    });
    socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    let last = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      const reply = waiting.get(id);
      waiting.delete(id);
      if (error) reply?.reject(new Error(error.message));
      else reply?.resolve(result);
    };
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        const id = ++last;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`${method} got no answer`));
        }, 15000);
        const done = (settle) => (value) => {
          clearTimeout(timer);
          settle(value);
        };
        waiting.set(id, { resolve: done(resolve), reject: done(reject) });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    return { send, stop };
  } catch (err) {
    await stop();
    throw err;
  }
}

module.exports = { chrome, startBrowser };

// A pretend failure detector, with the same API as Obico's, for tests and the demo.
// It fetches each picture like the real one, but sees what it's told to:
//   GET /level/none | suspect | failure
const http = require('node:http');

// Confidence of the box it reports, on a camera that normally scores nothing.
const LEVELS = { none: 0, suspect: 1.1, failure: 6 };

function fakeDetector() {
  const fake = { level: 'none', pictures: 0, down: false, lastUrl: null, center: [0.5, 0.6] };
  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  fake.server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const [, area, level] = url.pathname.split('/');
    if (area === 'level' && Object.hasOwn(LEVELS, level)) {
      fake.level = level;
      return json(res, 200, { level });
    }
    if (fake.down) return json(res, 503, { detections: [] });
    if (area === 'hc') return res.end('ok');
    if (area !== 'p') return json(res, 404, {});
    try {
      fake.lastUrl = url.searchParams.get('img');
      const answer = await fetch(fake.lastUrl);
      const data = Buffer.from(await answer.arrayBuffer());
      if (!answer.ok) throw new Error(`the picture answered ${answer.status}`);
      fake.pictures += 1;
      const { width, height } = require('../lib/failure-watch').imageSize(data);
      const [x, y] = fake.center;
      const box = [x * width, y * height, width * 0.25, height * 0.2];
      return json(res, 200, { detections: LEVELS[fake.level] ? [['failure', LEVELS[fake.level], box]] : [] });
    } catch (err) {
      return json(res, 400, { detections: [], message: err.message });
    }
  });
  fake.listen = (port = 0, host = '127.0.0.1') =>
    new Promise((resolve) => fake.server.listen(port, host, () => resolve(`http://127.0.0.1:${fake.server.address().port}`)));
  fake.stop = () => new Promise((resolve) => { fake.server.close(resolve); fake.server.closeAllConnections(); });
  return fake;
}

module.exports = { fakeDetector };

if (require.main === module)
  void fakeDetector()
    .listen(Number(process.env.PORT) || 3333, process.env.HOST || '127.0.0.1')
    .then((url) => console.log(`Pretend failure detector at ${url}`));

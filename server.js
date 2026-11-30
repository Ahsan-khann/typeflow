'use strict';

const path = require('path');
const express = require('express');
const scoresRouter = require('./routes/scores');
const store = require('./store/scores');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

/* ------------------------------------------------------------------
   Basic in-memory rate limiting: 20 API requests per IP per minute.
   ------------------------------------------------------------------ */
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 20;
const requestsByIp = new Map();

app.use('/api/', (req, res, next) => {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  let record = requestsByIp.get(ip);

  if (!record || now >= record.resetAt) {
    record = { count: 0, resetAt: now + WINDOW_MS };
    requestsByIp.set(ip, record);
  }

  record.count += 1;
  if (record.count > MAX_REQUESTS) {
    res.set('Retry-After', String(Math.ceil((record.resetAt - now) / 1000)));
    return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
  }

  return next();
});

// Drop stale records so the map does not grow without bound.
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of requestsByIp) {
    if (now >= record.resetAt) requestsByIp.delete(ip);
  }
}, WINDOW_MS);
cleanupTimer.unref();

// ---------- API ----------
// scoresRouter defines /scores, so mounting at /api yields /api/scores.
app.use('/api', scoresRouter);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Malformed JSON and unexpected errors return JSON, never an HTML stack trace.
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
});

// ---------- Start / serverless export ----------
const ready = store.init();

if (process.env.VERCEL || process.env.VERCEL_ENV) {
  // Vercel invokes this function per request; never call app.listen there.
  module.exports = async function handler(req, res) {
    await ready;
    return app(req, res);
  };
} else {
  ready
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Typeflow is running at http://localhost:${PORT}`);
        console.log(`Score backend: ${store.backend}`);
        if (store.backend === 'local-file') {
          console.log(`Scores are stored in ${store.DATA_FILE}`);
        }
      });
    })
    .catch((error) => {
      console.error('Could not start Typeflow:', error.message);
      process.exit(1);
    });
}

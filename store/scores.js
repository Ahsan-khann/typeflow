'use strict';

const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');

/* ------------------------------------------------------------------
   Score storage with two backends:

   1. Upstash Redis (Vercel Marketplace integration) when its REST URL and
      token are set — this is what makes the leaderboard common for all
      users after deployment. Legacy Vercel KV variables also work.
   2. A local JSON file for `npm start` on your own machine.

   Scores are stored as an append-only list, so concurrent writes cannot
   overwrite one another. Sorting/filtering happens on read.
   ------------------------------------------------------------------ */

const DATA_FILE = path.join(__dirname, '..', 'data', 'scores.json');
const KV_KEY = 'typeflow:scores';

// New Vercel Marketplace Redis exposes UPSTASH_*; old Vercel KV used KV_*.
const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const useKV = Boolean(redisUrl && redisToken);

// Vercel functions cannot write to the local file. Until Redis is connected,
// keep an empty in-memory list so the pages still load (saving is blocked).
const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const memoryOnly = isVercel && !useKV;

const kv = useKV ? new (require('@upstash/redis').Redis)({ url: redisUrl, token: redisToken }) : null;

let scores = [];
let writeQueue = Promise.resolve();

/** Prepare the active backend (called once before the server accepts traffic). */
async function init() {
  if (useKV) return; // no setup needed; the connection is made per request

  if (memoryOnly) {
    console.warn('Redis is not connected; using an empty in-memory leaderboard on Vercel.');
    scores = [];
    return;
  }

  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    scores = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;

    scores = [];
    if (error instanceof SyntaxError) {
      console.warn('Scores file was invalid JSON; starting with an empty leaderboard.');
    }
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    await fs.writeFile(DATA_FILE, '[]\n', 'utf8');
  }
}

/** Only send public fields back to the browser. */
function publicScore(score) {
  return {
    id: score.id,
    nickname: score.nickname,
    wpm: score.wpm,
    accuracy: score.accuracy,
    duration: score.duration,
    createdAt: score.createdAt
  };
}

/** Serialize local writes so simultaneous requests cannot overwrite each other. */
function persist() {
  const snapshot = JSON.stringify(scores, null, 2) + '\n';
  writeQueue = writeQueue
    .catch(function () {
      return undefined; // a previous failure must not block later writes
    })
    .then(function () {
      return fs.writeFile(DATA_FILE, snapshot, 'utf8');
    });
  return writeQueue;
}

/** Add a score and return the stored document. */
async function create(data) {
  const score = {
    id: randomUUID(),
    nickname: data.nickname,
    wpm: data.wpm,
    accuracy: data.accuracy,
    duration: data.duration,
    createdAt: new Date().toISOString()
  };

  if (useKV) {
    await kv.lpush(KV_KEY, JSON.stringify(score));
    return publicScore(score);
  }

  if (memoryOnly) {
    scores.push(score);
    return publicScore(score);
  }

  scores.push(score);
  try {
    await persist();
  } catch (error) {
    scores.pop(); // keep memory in sync if the write failed
    throw error;
  }
  return publicScore(score);
}

/** Parse an item coming back from KV (may already be an object). */
function parseItem(item) {
  if (typeof item === 'string') {
    try {
      return JSON.parse(item);
    } catch (error) {
      return null;
    }
  }
  return item;
}

/** Top scores for one duration, best WPM first. */
async function top(duration, limit) {
  let all;

  if (useKV) {
    const items = await kv.lrange(KV_KEY, 0, -1);
    all = items.map(parseItem).filter(Boolean);
  } else {
    all = scores;
  }

  return all
    .filter(function (score) {
      return score.duration === duration;
    })
    .sort(function (a, b) {
      return (
        b.wpm - a.wpm ||
        b.accuracy - a.accuracy ||
        a.createdAt.localeCompare(b.createdAt)
      );
    })
    .slice(0, limit || 10)
    .map(publicScore);
}

module.exports = {
  init,
  create,
  top,
  DATA_FILE,
  backend: useKV ? 'upstash-redis' : memoryOnly ? 'memory-only (connect Redis)' : 'local-file',
  // Used by the POST route to explain why saving is unavailable on Vercel.
  persistent: useKV || !memoryOnly
};

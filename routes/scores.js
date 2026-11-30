'use strict';

const express = require('express');
const store = require('../store/scores');

const router = express.Router();

const DURATIONS = [15, 30, 60];

/** Strict number parsing: undefined/null/empty string must not become 0. */
function toNumber(value) {
  if (value === undefined || value === null || value === '') return NaN;
  return Number(value);
}

/** Round to one decimal place so stored scores stay tidy. */
function round(value) {
  return Math.round(value * 10) / 10;
}

/**
 * POST /api/scores
 * Body: { nickname, wpm, accuracy, duration }
 */
router.post('/scores', async (req, res, next) => {
  const body = req.body || {};
  const errors = [];

  const nickname = typeof body.nickname === 'string' ? body.nickname.trim() : '';
  if (nickname.length < 2 || nickname.length > 20) {
    errors.push('nickname must be between 2 and 20 characters');
  }

  const wpm = toNumber(body.wpm);
  if (!Number.isFinite(wpm) || wpm < 0 || wpm > 300) {
    errors.push('wpm must be a number between 0 and 300');
  }

  const accuracy = toNumber(body.accuracy);
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100) {
    errors.push('accuracy must be a number between 0 and 100');
  }

  const duration = toNumber(body.duration);
  if (!DURATIONS.includes(duration)) {
    errors.push('duration must be 15, 30 or 60');
  }

  if (errors.length) return res.status(400).json({ errors });

  if (!store.persistent) {
    return res.status(503).json({
      error: 'Leaderboard storage is not configured. Connect a Redis store in Vercel.'
    });
  }

  try {
    const score = await store.create({
      nickname,
      wpm: round(wpm),
      accuracy: round(accuracy),
      duration
    });

    return res.status(201).json({ score });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/scores?duration=30
 * Returns the top 10 scores for that duration.
 */
router.get('/scores', async (req, res, next) => {
  const duration = toNumber(req.query.duration);
  const errors = [];

  if (!DURATIONS.includes(duration)) errors.push('duration must be 15, 30 or 60');

  if (errors.length) return res.status(400).json({ errors });

  try {
    return res.json({
      duration,
      scores: await store.top(duration, 10)
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;

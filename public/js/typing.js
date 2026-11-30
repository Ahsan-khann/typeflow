/* ------------------------------------------------------------------
   Typeflow typing test — frontend logic (no framework required)

   Flow: load a word list -> build a long passage -> capture keystrokes
   in a hidden input -> colour each character -> run a timer -> show
   results -> optionally POST the score to the API.
   ------------------------------------------------------------------ */

(function () {
  'use strict';

  // ---------- DOM references ----------
  const el = {
    testScreen: document.getElementById('test-screen'),
    resultScreen: document.getElementById('result-screen'),
    typingArea: document.getElementById('typing-area'),
    words: document.getElementById('words'),
    input: document.getElementById('typing-input'),
    duration: document.getElementById('duration'),
    timer: document.getElementById('timer'),
    progressFill: document.getElementById('progress-fill'),
    accuracyStat: document.getElementById('accuracy-stat'),
    liveWpm: document.getElementById('live-wpm'),
    liveAccuracy: document.getElementById('live-accuracy'),
    loadError: document.getElementById('load-error'),
    resultMeta: document.getElementById('result-meta'),
    resultWpm: document.getElementById('result-wpm'),
    resultAccuracy: document.getElementById('result-accuracy'),
    resultCorrect: document.getElementById('result-correct'),
    resultIncorrect: document.getElementById('result-incorrect'),
    nickname: document.getElementById('nickname'),
    saveScore: document.getElementById('save-score'),
    saveStatus: document.getElementById('save-status'),
    tryAgain: document.getElementById('try-again')
  };

  // ---------- Constants ----------
  const INITIAL_WORDS = 120; // enough for a full 60-second test
  const EXTRA_WORDS = 60; // appended when the caret approaches the end
  const REFILL_AT = 30; // refill once fewer than 30 characters remain

  // `beforeinput` gives us text plus the input type (including Backspace)
  // on desktop and mobile. Older browsers fall back to `keydown`.
  const supportsBeforeInput = 'onbeforeinput' in document;

  // ---------- State ----------
  const state = {
    wordBank: [],
    target: '',
    charEls: [],
    currentEl: null,
    typed: [], // typed character at each index (used to undo with Backspace)
    index: 0,
    correct: 0,
    incorrect: 0,
    duration: Number(el.duration.value),
    startedAt: 0,
    finishedElapsedMs: 0,
    endsAt: 0,
    tickId: null,
    running: false,
    finished: false,
    tabArmed: false,
    saved: false,
    result: null
  };

  // ---------- Passage building ----------

  /** Pick random words from the active word bank, avoiding immediate repeats. */
  function randomWords(count) {
    const picked = [];
    for (let i = 0; i < count; i += 1) {
      let word = state.wordBank[Math.floor(Math.random() * state.wordBank.length)];
      if (word === picked[picked.length - 1] && state.wordBank.length > 1) {
        word = state.wordBank[(state.wordBank.indexOf(word) + 1) % state.wordBank.length];
      }
      picked.push(word);
    }
    return picked;
  }

  /** Create one character span and keep a reference for fast updates. */
  function createCharEl(char) {
    const span = document.createElement('span');
    span.className = char === ' ' ? 'char space' : 'char';
    span.textContent = char;
    state.charEls.push(span);
    return span;
  }

  /** Append more random words so the passage never runs out mid-test. */
  function appendWords(count) {
    const extra = randomWords(count).join(' ');
    const separator = state.target.length ? ' ' : '';
    const start = state.target.length + separator.length;

    state.target += separator + extra;

    const fragment = document.createDocumentFragment();
    for (let i = start; i < state.target.length; i += 1) {
      fragment.appendChild(createCharEl(state.target[i]));
    }
    el.words.appendChild(fragment);
  }

  /** Move the blinking caret to the character at state.index. */
  function markCurrent() {
    if (state.currentEl) state.currentEl.classList.remove('current');
    state.currentEl = state.charEls[state.index] || null;
    if (state.currentEl) state.currentEl.classList.add('current');
  }

  function buildPassage() {
    state.target = '';
    state.charEls = [];
    state.currentEl = null;
    state.typed = [];
    state.index = 0;
    state.correct = 0;
    state.incorrect = 0;

    el.words.textContent = '';
    appendWords(INITIAL_WORDS);
    markCurrent();
  }

  // ---------- Character updates ----------

  function updateChar(index, typedChar, isCorrect) {
    const span = state.charEls[index];
    if (!span) return;

    span.classList.remove('correct', 'incorrect');
    if (isCorrect) {
      span.classList.add('correct');
      span.textContent = state.target[index];
    } else {
      span.classList.add('incorrect');
      // Show what was actually typed, so mistakes are easy to spot.
      span.textContent = typedChar === ' ' ? '␣' : typedChar;
    }
  }

  function resetChar(index) {
    const span = state.charEls[index];
    if (!span) return;
    span.classList.remove('correct', 'incorrect');
    span.textContent = state.target[index];
  }

  // ---------- Stats ----------

  function getElapsedMs() {
    if (!state.running) return state.finished ? state.finishedElapsedMs : 0;
    return Math.max(performance.now() - state.startedAt, 0);
  }

  /** Standard typing-test formula: (correct characters / 5) / minutes. */
  function computeStats(elapsedMs) {
    const total = state.correct + state.incorrect;
    const accuracy = total === 0 ? 100 : (state.correct / total) * 100;
    const minutes = Math.max(elapsedMs, 1000) / 60000; // avoid divide-by-zero spikes
    const wpm = state.correct / 5 / minutes;
    return {
      wpm: Math.round(wpm * 10) / 10,
      accuracy: Math.round(accuracy * 10) / 10,
      total
    };
  }

  function updateLiveStats() {
    const stats = computeStats(getElapsedMs());
    el.liveWpm.textContent = String(Math.round(stats.wpm));
    el.liveAccuracy.textContent = Math.round(stats.accuracy) + '%';
  }

  /** Fill the thin bar under the passage as test time elapses. */
  function updateProgress() {
    const elapsed = getElapsedMs();
    const ratio = Math.min(elapsed / (state.duration * 1000), 1);
    el.progressFill.style.width = (ratio * 100).toFixed(1) + '%';
  }

  // ---------- Typing input ----------

  function startTest() {
    if (state.running || state.finished) return;
    state.running = true;
    state.startedAt = performance.now();
    state.endsAt = state.startedAt + state.duration * 1000;
    state.tickId = window.setInterval(tick, 100);
  }

  function handleType(char) {
    if (state.finished || !state.running) return;
    if (char === '\n' || char === '\r' || char === '\t') return;

    if (state.index >= state.target.length) appendWords(EXTRA_WORDS);

    const expected = state.target[state.index];
    const isCorrect = char === expected;

    state.typed[state.index] = char;
    if (isCorrect) state.correct += 1;
    else state.incorrect += 1;

    updateChar(state.index, char, isCorrect);
    state.index += 1;
    markCurrent();
    updateLiveStats();

    // Keep some runway ahead of the caret.
    if (state.target.length - state.index < REFILL_AT) appendWords(EXTRA_WORDS);
  }

  function handleBackspace() {
    if (state.finished || !state.running || state.index === 0) return;

    const index = state.index - 1;
    const typedChar = state.typed[index];
    if (typedChar === state.target[index]) state.correct -= 1;
    else state.incorrect -= 1;

    state.typed[index] = undefined;
    resetChar(index);
    state.index = index;
    markCurrent();
    updateLiveStats();
  }

  function tick() {
    const remaining = Math.max(0, Math.ceil((state.endsAt - performance.now()) / 1000));
    el.timer.textContent = String(remaining);
    updateLiveStats();
    updateProgress();
    if (remaining === 0) finishTest();
  }

  // ---------- Test lifecycle ----------

  function setSaveStatus(message, kind) {
    el.saveStatus.textContent = message;
    el.saveStatus.className = kind ? 'save-status ' + kind : 'save-status';
  }

  function finishTest() {
    if (!state.running || state.finished) return;

    state.finishedElapsedMs = Math.max(performance.now() - state.startedAt, 1000);
    state.running = false;
    state.finished = true;
    state.tabArmed = false;
    window.clearInterval(state.tickId);
    state.tickId = null;
    el.timer.textContent = '0';
    el.input.blur();
    updateProgress();

    const stats = computeStats(state.finishedElapsedMs);
    el.accuracyStat.style.setProperty('--fill', stats.accuracy + '%');
    state.result = {
      wpm: stats.wpm,
      accuracy: stats.accuracy,
      duration: state.duration
    };

    el.resultMeta.textContent = 'English · ' + state.duration + ' seconds';
    el.resultWpm.textContent = String(Math.round(stats.wpm));
    el.resultAccuracy.textContent = stats.accuracy + '%';
    el.resultCorrect.textContent = String(state.correct);
    el.resultIncorrect.textContent = String(state.incorrect);

    setSaveStatus('', '');
    el.saveScore.disabled = false;
    el.saveScore.textContent = 'Save score';
    state.saved = false;
    try {
      el.nickname.value = localStorage.getItem('typeflow.nickname') || '';
    } catch (error) {
      // Storage may be disabled; the nickname is still usable this session.
    }

    el.testScreen.classList.add('hidden');
    el.resultScreen.classList.remove('hidden');
    el.resultScreen.setAttribute('aria-hidden', 'false');
    el.nickname.focus();
  }

  function resetTest() {
    if (state.tickId) window.clearInterval(state.tickId);

    state.tickId = null;
    state.running = false;
    state.finished = false;
    state.tabArmed = false;
    state.saved = false;
    state.result = null;
    state.finishedElapsedMs = 0;

    el.timer.textContent = String(state.duration);
    el.liveWpm.textContent = '0';
    el.liveAccuracy.textContent = '100%';
    el.accuracyStat.style.setProperty('--fill', '100%');
    updateProgress();
    setSaveStatus('', '');
    el.saveScore.disabled = false;
    el.saveScore.textContent = 'Save score';
    el.input.value = '';

    el.resultScreen.classList.add('hidden');
    el.resultScreen.setAttribute('aria-hidden', 'true');
    el.testScreen.classList.remove('hidden');

    buildPassage();
    el.input.focus();
  }

  // ---------- Word loading ----------

  async function loadWords() {
    if (state.wordBank.length) return state.wordBank;

    const response = await fetch('/data/english.json');
    if (!response.ok) throw new Error('request failed with status ' + response.status);

    const data = await response.json();
    if (!Array.isArray(data.words) || data.words.length < 200) {
      throw new Error('word list is missing or too short');
    }

    state.wordBank = data.words;
    return data.words;
  }

  async function prepareTest() {
    el.loadError.classList.add('hidden');
    try {
      await loadWords();
      resetTest();
    } catch (error) {
      el.loadError.textContent = 'Could not load English words: ' + error.message;
      el.loadError.classList.remove('hidden');
    }
  }

  // ---------- Saving ----------

  async function saveScore() {
    if (state.saved || !state.result) return;

    const nickname = el.nickname.value.trim();
    if (nickname.length < 2 || nickname.length > 20) {
      setSaveStatus('Nickname must be between 2 and 20 characters.', 'error');
      el.nickname.focus();
      return;
    }

    el.saveScore.disabled = true;
    el.saveScore.textContent = 'Saving…';
    setSaveStatus('Saving your score…', '');

    try {
      const response = await fetch('/api/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: nickname, ...state.result })
      });
      const data = await response.json().catch(function () {
        return {};
      });

      if (!response.ok) {
        const message =
          (Array.isArray(data.errors) && data.errors.join(' ')) ||
          data.error ||
          'Could not save your score. Please try again.';
        throw new Error(message);
      }

      state.saved = true;
      try {
        localStorage.setItem('typeflow.nickname', nickname);
      } catch (error) {
        // Ignore unavailable localStorage.
      }
      el.saveScore.textContent = 'Saved ✓';
      setSaveStatus('Score saved! View it on the leaderboard.', 'success');
    } catch (error) {
      el.saveScore.disabled = false;
      el.saveScore.textContent = 'Save score';
      setSaveStatus(error.message, 'error');
    }
  }

  // ---------- Event wiring ----------

  // `beforeinput` covers desktop typing, paste and mobile keyboards.
  el.input.addEventListener('beforeinput', function (event) {
    event.preventDefault(); // we render the passage ourselves
    if (state.finished) return;

    startTest(); // the timer starts on the very first keypress

    if (event.inputType === 'deleteContentBackward') {
      handleBackspace();
      return;
    }
    if (event.inputType === 'deleteContentForward') return;

    const text = event.data || '';
    for (const char of text) handleType(char);
  });

  // Fallback for browsers without `beforeinput`; also keeps Tab in the input.
  el.input.addEventListener('keydown', function (event) {
    if (event.key === 'Tab' && !state.finished) {
      event.preventDefault();
      return;
    }
    if (supportsBeforeInput || state.finished) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      startTest();
      handleBackspace();
    } else if (event.key.length === 1) {
      event.preventDefault();
      startTest();
      handleType(event.key);
    }
  });

  // Tab then Enter restarts from the result screen.
  document.addEventListener('keydown', function (event) {
    if (!state.finished) return;

    if (event.key === 'Tab') {
      // Arm the restart shortcut but leave normal focus navigation intact.
      state.tabArmed = true;
      return;
    }
    if (event.key === 'Enter' && state.tabArmed) {
      event.preventDefault();
      state.tabArmed = false;
      resetTest();
      return;
    }
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
      state.tabArmed = false;
    }
  });

  el.typingArea.addEventListener('click', function () {
    if (!state.finished) el.input.focus();
  });

  el.duration.addEventListener('change', function () {
    state.duration = Number(el.duration.value);
    if (state.wordBank.length) resetTest();
    else el.timer.textContent = String(state.duration);
  });

  el.tryAgain.addEventListener('click', resetTest);
  el.saveScore.addEventListener('click', saveScore);

  el.nickname.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !state.tabArmed) {
      event.preventDefault();
      saveScore();
    }
  });

  // ---------- Boot ----------
  prepareTest();
})();

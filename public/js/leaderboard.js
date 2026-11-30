/* ------------------------------------------------------------------
   Leaderboard page: fetch the top 10 scores for the selected
   duration and render them in a table.
   ------------------------------------------------------------------ */

(function () {
  'use strict';

  const body = document.getElementById('leaderboard-body');
  const durationSelect = document.getElementById('leaderboard-duration');
  const errorEl = document.getElementById('leaderboard-error');

  // Ensures a slow earlier response cannot overwrite a newer selection.
  let latestRequest = 0;

  /** Replace the table body with a single informational message. */
  function showMessage(text) {
    body.textContent = '';
    const row = document.createElement('tr');
    row.className = 'message-row';
    const cell = document.createElement('td');
    cell.className = 'empty-state';
    cell.colSpan = 5;
    cell.textContent = text;
    row.appendChild(cell);
    body.appendChild(row);
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function renderScores(scores) {
    body.textContent = '';

    if (!scores.length) {
      showMessage('No scores yet for this duration. Be the first!');
      return;
    }

    scores.forEach(function (score, index) {
      const row = document.createElement('tr');
      const cells = [
        { className: 'rank', text: String(index + 1), label: '#' },
        { className: 'nickname', text: score.nickname, label: 'Nickname' },
        { className: 'number wpm', text: String(score.wpm), label: 'WPM' },
        { className: 'number', text: score.accuracy + '%', label: 'Accuracy' },
        { className: 'date', text: formatDate(score.createdAt), label: 'Date' }
      ];

      cells.forEach(function (data) {
        const cell = document.createElement('td');
        cell.className = data.className;
        cell.dataset.label = data.label;
        if (data.className === 'rank') {
          // Neutral rank chip; colours stay decorative, not symbolic.
          const badge = document.createElement('span');
          badge.className = 'rank-badge';
          badge.textContent = data.text;
          cell.appendChild(badge);
        } else {
          cell.textContent = data.text;
        }
        row.appendChild(cell);
      });

      row.classList.add('row-in');
      row.style.animationDelay = index * 40 + 'ms';
      body.appendChild(row);
    });
  }

  async function loadScores() {
    const requestId = ++latestRequest;
    const duration = durationSelect.value;

    errorEl.classList.add('hidden');
    showMessage('Loading scores…');

    try {
      const query = '?duration=' + encodeURIComponent(duration);
      const response = await fetch('/api/scores' + query);
      const data = await response.json().catch(function () {
        return {};
      });

      if (!response.ok) {
        const message =
          (Array.isArray(data.errors) && data.errors.join(' ')) ||
          data.error ||
          'Could not load the leaderboard.';
        throw new Error(message);
      }

      // A different filter was chosen while this request was in flight.
      if (requestId !== latestRequest) return;

      renderScores(Array.isArray(data.scores) ? data.scores : []);
    } catch (error) {
      if (requestId !== latestRequest) return;
      showMessage('No scores available right now.');
      errorEl.textContent = error.message;
      errorEl.classList.remove('hidden');
    }
  }

  durationSelect.addEventListener('change', loadScores);

  loadScores();
})();

'use strict';
// What the desktop shell and the page reported, kept beside the player's saves so a fault can be
// looked into after the game is gone. One JSON line per entry, without anyone's folders.
const fs = require('fs');
const path = require('path');
const { sanitizeErrorText } = require('../src/core/errorText.js');

const MAX_BYTES = 512 * 1024; // of the current file; one older file is kept beside it
const MAX_KINDS = 1000;       // different entries in one session
const TEXT_MAX = 1000;

function clean(value) {
  if (typeof value === 'string') return sanitizeErrorText(value, TEXT_MAX);
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    // A folder field can end in the account name, and says nothing the log needs.
    return Object.fromEntries(Object.entries(value).filter(([key]) => !/path$/i.test(key))
      .map(([key, item]) => [key, clean(item)]));
  }
  return value;
}

function createSessionLog({ file, fsApi = fs, now = () => new Date() }) {
  const seen = new Map();
  let target = null;
  let size = 0;

  function append(entry) {
    if (!target) {
      const chosen = file();
      fsApi.mkdirSync(path.dirname(chosen), { recursive: true });
      try { size = fsApi.statSync(chosen).size; } catch { size = 0; }
      target = chosen;
    }
    const line = `${JSON.stringify({ at: now().toISOString(), ...entry })}\n`;
    const bytes = Buffer.byteLength(line);
    if (size > 0 && size + bytes > MAX_BYTES) {
      fsApi.renameSync(target, `${target}.1`);
      size = 0;
    }
    fsApi.appendFileSync(target, line, 'utf8');
    size += bytes;
  }

  // A fault that repeats every frame is written the 1st, 10th, 100th... time it happens.
  function write(status, details = {}) {
    try {
      const entry = { status, ...clean(details) };
      const key = JSON.stringify(entry);
      const times = (seen.get(key) || 0) + 1;
      if (times === 1 && seen.size >= MAX_KINDS) return;
      seen.set(key, times);
      if (times > 1 && !/^10+$/.test(String(times))) return;
      append(times > 1 ? { ...entry, times } : entry);
      if (seen.size === MAX_KINDS && times === 1) append({ status: 'log-full' });
    } catch { /* the log must never disturb the game */ }
  }

  /** The last entries written up to a moment, oldest first. */
  function tail(until, count = 30) {
    const rows = [];
    for (const suffix of ['.1', '']) {
      let text;
      try { text = fsApi.readFileSync(file() + suffix, 'utf8'); } catch { continue; }
      for (const line of text.split('\n')) {
        try { rows.push(JSON.parse(line)); } catch { /* blank, or cut short by a power loss */ }
      }
    }
    return rows.filter(row => Date.parse(row?.at) <= until).slice(-count);
  }

  return { write, tail };
}

module.exports = { createSessionLog, MAX_BYTES };

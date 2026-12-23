#!/usr/bin/env node
// Prints the prompt-cache usage of a Claude Code session, one line per API call.
// Reads local files only, prints token counts only (never message content).
//
//   node cache-usage.mjs <session-id | path/to/session.jsonl>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = process.argv[2];
if (!arg) { console.error('Usage: node cache-usage.mjs <session-id | path/to/session.jsonl>'); process.exit(1); }

const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
function find(id) {
  for (const dir of fs.readdirSync(root)) { const f = path.join(root, dir, id + '.jsonl'); if (fs.existsSync(f)) return f; }
}
const file = arg.endsWith('.jsonl') ? arg : find(arg);
if (!file || !fs.existsSync(file)) { console.error('Session not found: ' + arg); process.exit(1); }

const lines = f => fs.readFileSync(f, 'utf8').split('\n').flatMap(l => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
const calls = new Map(); // a reply is split over several lines that share one message id: keep the last

for (const e of lines(file)) {
  const u = e.type === 'assistant' && e.message && e.message.usage;
  if (u && e.message.model !== '<synthetic>') calls.set(e.message.id, { at: e.timestamp, kind: 'message', u });
}
// Side questions (/btw) are not in the conversation file; they are logged next to it
const side = path.join(file.slice(0, -'.jsonl'.length), 'subagents', 'model-calls', 'calls.jsonl.record');
if (fs.existsSync(side)) for (const e of lines(side)) {
  const a = e.attachment, u = a && a.came && a.came.usage;
  if (u && a.source === 'fork') calls.set(e.uuid, { at: e.timestamp, kind: 'side (/btw)', u });
}

const rows = [...calls.values()].filter(c => (c.u.cache_read_input_tokens || 0) + (c.u.cache_creation_input_tokens || 0) + (c.u.input_tokens || 0) > 0).sort((a, b) => a.at.localeCompare(b.at));
let last;
console.table(rows.map(({ at, kind, u }) => {
  const t = Date.parse(at), read = u.cache_read_input_tokens || 0, written = u.cache_creation_input_tokens || 0, plain = u.input_tokens || 0;
  const row = { 'time (UTC)': at.slice(0, 19).replace('T', ' '), 'min since previous': last ? Math.round((t - last) / 6e4) : '', call: kind, 'cache read': read, 'cache written': written, uncached: plain, 'read %': +(100 * read / (read + written + plain)).toFixed(1) };
  last = t; return row;
}));

// The office itself: the saved layout, who has which desk, and desk decorations.
// Lives in DATA_DIR/office.json, next to the accounts.
const fs = require('fs');
const path = require('path');
const MAP = require('./public/map.js');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'office.json');

// layout stays null until an admin saves one, so improvements to the built-in office still reach everyone.
let db = { rev: 0, layout: null, desks: {}, decor: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch (e) {
  if (e.code !== 'ENOENT') { // never write over a file we couldn't read
    console.error('[hovr] office.json is unreadable, starting with the built-in office:', e.message);
    try { fs.renameSync(FILE, `${FILE}.broken-${Date.now()}`); } catch (err) { /* ignore */ }
  }
}
const saved = db.layout && MAP.clean(db.layout);
if (saved) MAP.load(db.layout = MAP.addStreetLamps(saved)); // maps saved before street lamps existed get them once
for (const k of Object.keys(db.desks)) if (!MAP.pods[k]) delete db.desks[k];

function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(FILE + '.tmp', FILE);
    return true;
  } catch (e) { console.error('[hovr] could not save office.json:', e.message); return false; }
}

const state = () => ({ rev: db.rev, layout: MAP.layout, decor: db.decor });

// Returns an error message, or nothing when it worked.
function saveLayout(raw, rev) {
  if (rev !== db.rev) return 'Someone else changed the map while you were editing. Close the map maker and open it again.';
  const layout = MAP.clean(raw);
  if (!layout) return 'That map could not be read';
  const lost = Object.keys(db.desks).find((k) => !layout.pods[k]);
  if (lost !== undefined) return `${db.desks[lost].name} has one of the desks you deleted. Undo that, then save.`;
  const [problem] = MAP.problems(layout);
  if (problem) return problem;
  const before = { layout: db.layout, rev: db.rev };
  db.layout = layout; db.rev++;
  if (!save()) { Object.assign(db, before); return 'The server could not save the map. Try again.'; }
  MAP.load(layout);
}

function setDecor(email, d) {
  if (!d || typeof d !== 'object') return false;
  const out = {};
  for (const [slot, kind] of Object.entries(MAP.DECOR_SLOTS)) if (MAP.DECOR[kind].includes(d[slot])) out[slot] = d[slot];
  db.decor[email] = out;
  return save();
}

function forget(email) {
  for (const k of Object.keys(db.desks)) if (db.desks[k].email === email) delete db.desks[k];
  delete db.decor[email];
  save();
}

module.exports = { desks: db.desks, state, save, saveLayout, setDecor, forget };

// Where saved games go. In the Linux app (and whenever the game is served by
// server.py) each save is a file on this computer (server.py /api/save), so
// it's safe even if the browser's data is cleared. Every save also goes into
// the browser's own storage, which is all the website version has. Loading
// takes whichever of the two is newer.
const KEY = 'blockbrawl.save.';

export async function loadSave(slot) {
  let local = null, file = null;
  try { local = JSON.parse(localStorage.getItem(KEY + slot) || 'null'); } catch { local = null; }
  try {
    const r = await fetch(`api/save/${slot}`, { cache: 'no-store' });
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) file = await r.json();
  } catch { file = null; }
  return [local, file].filter((s) => s && typeof s === 'object').sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0] || null;
}

export function writeSave(slot, data) {
  const text = JSON.stringify(data);
  try { localStorage.setItem(KEY + slot, text); } catch { /* storage full or blocked: the file still has it */ }
  fetch(`api/save/${slot}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text, keepalive: text.length < 60000 }).catch(() => {});
}

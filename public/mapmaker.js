// Map maker (admins only): drag objects in, move, turn, recolour or delete them, change floors and themes, save for everyone.
const Maker = (() => {
  const T = MAP.T, C = MAP.CATALOG, POD = { name: 'Personal desk', w: 6, h: 4 };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const btn = (text, fn, cls, title) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; if (title) b.title = title; return b; };
  let on = false, draft, saved = '', undo = [], redo = [], sel = null, drag = null, pan = null, tab = 'Objects', area = -1, saving = false;

  const info = (o) => (o.t ? C[o.t] : POD);                    // desks have no type
  const asObj = (o) => (o.t ? o : { t: 'pod', x: o.x, y: o.y });
  const size = (o) => (o.t ? MAP.sizeOf(o) : { w: 6, h: 4 });
  const claim = (o) => desks[draft.pods.indexOf(o)];
  const without = (o) => ({ ...draft, objects: draft.objects.filter((b) => b !== o), pods: draft.pods.map((d) => (d === o ? null : d)) });
  const fits = (o, at) => MAP.canPlace(without(o), { ...asObj(o), ...at });
  const changed = () => JSON.stringify(draft) !== saved;

  function refresh(all) {
    MAP.load(draft); Art.set({ theme: draft.theme });
    if (all) renderPanel();
    renderTop(); renderTools();
    try { if (changed()) localStorage.hovrDraft = JSON.stringify({ rev: Extras.office.rev, layout: draft }); else localStorage.removeItem('hovrDraft'); } catch (e) { /* storage full */ }
  }
  function change(fn) { undo.push(JSON.stringify(draft)); if (undo.length > 100) undo.shift(); redo = []; fn(); refresh(); }
  function travel(from, to) { if (!from.length) return; to.push(JSON.stringify(draft)); draft = JSON.parse(from.pop()); sel = null; stopDrag(); refresh(true); }

  // ---------- open / close / save ----------
  function open() {
    if (on) return;
    on = true; undo = []; redo = []; sel = null; tab = 'Objects';
    saved = JSON.stringify(Extras.office.layout); draft = JSON.parse(saved);
    try {
      const d = JSON.parse(localStorage.hovrDraft || 'null'), l = d && d.rev === Extras.office.rev && MAP.clean(d.layout);
      if (l) { draft = l; toast('Picked up the changes you hadn\'t saved'); }
    } catch (e) { /* ignore */ }
    $('admin').hidden = $('linkCard').hidden = $('decor').hidden = true; document.body.dataset.cur = '';
    document.body.classList.add('making'); $('maker').hidden = $('makerTop').hidden = false;
    camPad.l = 276; camPad.t = 64; camPad.b = 90; path = null;
    refresh(true);
  }
  function close() {
    on = false; stopDrag(); sel = null; localStorage.removeItem('hovrDraft');
    document.body.classList.remove('making'); $('maker').hidden = $('makerTop').hidden = $('makerTools').hidden = true;
    camPad.l = camPad.t = camPad.b = 0; camOff.x = camOff.y = 0; document.body.dataset.cur = '';
    Extras.apply();
  }
  function save() {
    if (saving) return;
    const [problem] = MAP.problems(draft); if (problem) return toast(problem);
    const layout = MAP.clean(draft); if (!layout || JSON.stringify(layout).length > 90000) return toast('The map has too many objects to save. Remove a few.');
    saving = true; renderTop();
    socket.timeout(8000).emit('layout:save', { layout, rev: Extras.office.rev }, (err, res) => {
      saving = false;
      if (err || res.error) { renderTop(); return toast(err ? 'Could not reach the server. Your changes are still here, try again.' : res.error); }
      Extras.office.layout = layout; Extras.office.rev = res.rev; close(); toast('Saved. Everyone sees the new office now.');
    });
  }

  // ---------- panels ----------
  function renderTop() {
    const t = $('makerTop'); t.innerHTML = '';
    const u = btn('↶ Undo', () => travel(undo, redo)), r = btn('↷ Redo', () => travel(redo, undo)); u.disabled = !undo.length; r.disabled = !redo.length;
    const reset = btn('Original office', () => { change(() => { draft = MAP.defaultLayout(); sel = null; }); refresh(true); }, '', 'Go back to the office as it came. You can undo this.');
    const x = btn('Cancel', () => { if (changed() && x.textContent !== 'Discard changes?') { x.textContent = 'Discard changes?'; return; } close(); });
    const s = btn(saving ? 'Saving…' : 'Save for everyone', save, 'save'); s.disabled = saving || !changed();
    t.append(el('b', '', 'Map maker'), u, r, reset, x, s);
  }
  function thumb(o) {
    const cv = el('canvas'), k = info(o), up = o.t ? k.tall || 6 : 24, w = k.w * T + 12, h = k.h * T + up + 10, s = Math.min(132 / w, 104 / h, 2.4);
    cv.width = 144; cv.height = 112; const c = cv.getContext('2d');
    c.translate(72 - (w - 12) * s / 2, 56 - h * s / 2 + up * s); c.scale(s, s);
    if (o.t) Art.drawObject(c, { ...o, x: 0, y: 0 }); else Art.drawPodPreview(c, { x: 0, y: 0 });
    return cv;
  }
  const START = { sofa: 0, loveseat: 1, armchair: 3, beanbag: 4, stool: 4, rug: 0, stripes: 1, roundrug: 3, carpet: 7, bookshelf: 0, divider: 0, arcade: 6, art: 1, chair: 0 };
  function renderPanel() {
    const p = $('maker'); p.innerHTML = '';
    const tabs = el('nav'); for (const n of ['Objects', 'Floors', 'Theme']) tabs.append(btn(n, () => { tab = n; renderPanel(); }, n === tab ? 'on' : ''));
    p.append(tabs); const body = el('div', 'body'); p.append(body);
    if (tab === 'Objects') {
      const groups = {}; for (const [t, k] of Object.entries(C)) (groups[k.group] ||= []).push({ t, name: k.name });
      groups.Office.unshift({ name: POD.name });
      for (const [g, items] of Object.entries(groups)) {
        body.append(el('h4', '', g)); const grid = el('div', 'grid');
        for (const it of items) {
          const o = it.t ? { t: it.t, x: 0, y: 0 } : { x: 0, y: 0 }; if (it.t && C[it.t].color) o.c = START[it.t] ?? 0;
          const b = el('button'); b.type = 'button'; b.title = `Drag ${it.name} onto the map`; b.append(thumb(o), el('span', '', it.name));
          b.onpointerdown = (e) => { e.preventDefault(); sel = null; renderTools(); beginDrag({ ...o }, e, true); };
          grid.append(b);
        }
        body.append(grid);
      }
    } else if (tab === 'Floors') {
      body.append(el('h4', '', 'Where')); const list = el('div', 'areas');
      [['Open floor', -1], ...MAP.rooms.map((r, i) => [r.name, i])].forEach(([n, i]) => list.append(btn(n, () => { area = i; renderPanel(); }, i === area ? 'on' : '')));
      body.append(list, el('h4', '', 'Floor')); const grid = el('div', 'grid');
      const NAMES = { oak: 'Light wood', walnut: 'Dark wood', parquet: 'Parquet', checker: 'Checkered', tile: 'Tiles', carpetBlue: 'Blue carpet', carpetGreen: 'Green carpet', carpetPurple: 'Purple carpet', carpetGrey: 'Grey carpet', grass: 'Grass' };
      const now = area < 0 ? draft.floors.open : draft.floors.rooms[area];
      for (const f of MAP.FLOORS) {
        const cv = el('canvas'); cv.width = 144; cv.height = 112; const c = cv.getContext('2d'); c.scale(1.5, 1.5); Art.drawFloorSample(c, f, 96, 75);
        const b = btn('', () => { change(() => { if (area < 0) draft.floors.open = f; else draft.floors.rooms[area] = f; }); renderPanel(); }, f === now ? 'on' : ''); b.append(cv, el('span', '', NAMES[f])); grid.append(b);
      }
      body.append(grid);
    } else {
      body.append(el('h4', '', 'Season or occasion')); const list = el('div', 'areas');
      for (const [k, n] of [['none', '🏢 Everyday'], ['winter', '❄️ Winter: snow and lights'], ['spring', '🌸 Spring: blossoms'], ['autumn', '🍂 Autumn: falling leaves'], ['party', '🎈 Party: colour everywhere']]) list.append(btn(n, () => { change(() => (draft.theme = k)); renderPanel(); }, draft.theme === k ? 'on' : ''));
      body.append(list, el('p', '', 'Everyone sees the theme once you save.'));
    }
  }
  function renderTools() {
    const p = $('makerTools'); p.innerHTML = ''; p.hidden = !sel; if (!sel) return;
    const o = sel, k = info(o), own = o.t ? null : claim(o);
    const row = el('div', 'row'); row.append(el('b', '', own ? `${own.name}'s desk` : k.name));
    if (k.rot) row.append(btn('⟳ Turn', turn, '', 'Turn (R)'));
    if (k.color) { const sw = el('span', 'swatches'); Art.PAL.forEach((c, i) => { const b = btn('', () => change(() => (o.c = i)), (o.c ?? 0) === i ? 'on' : '', 'Colour'); b.style.background = c; sw.append(b); }); row.append(sw); }
    if (k.size) for (const [d, label] of [['w', 'Width'], ['h', 'Height']]) {
      const by = (n) => () => { const v = (o[d] || k[d]) + n; if (v < 1 || v > (d === 'w' ? 50 : 40)) return; if (!fits(o, { [d]: v })) return toast('No room to stretch it that way'); change(() => (o[d] = v)); };
      const g = el('span', 'size'); g.append(btn('−', by(-1), '', `${label} smaller`), el('i', '', `${label} ${o[d] || k[d]}`), btn('+', by(1), '', `${label} bigger`)); row.append(g);
    }
    if (o.t) row.append(btn('Copy', copy, '', 'Make another one'));
    row.append(btn('Delete', remove, 'del', 'Delete (Del)')); p.append(row);
    if (o.t && k.layer !== 'floor') {
      const l = el('div', 'row link'), url = el('input'), name = el('input');
      url.placeholder = 'Paste a link to open when clicked'; url.value = o.link || ''; name.placeholder = 'Label, e.g. Team Miro'; name.value = o.label || ''; name.maxLength = 40; name.className = 'name';
      const set = () => {
        let v = url.value.trim(); if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v;
        const link = MAP.cleanLink(v); if (v && !link) return toast('That link doesn\'t look right. It should start with https://');
        const label = link ? name.value.trim() : ''; if (link === (o.link || '') && label === (o.label || '')) return;
        undo.push(JSON.stringify(draft)); redo = []; if (link) o.link = link; else delete o.link; if (label) o.label = label; else delete o.label;
        url.value = link; MAP.load(draft); renderTop(); try { localStorage.hovrDraft = JSON.stringify({ rev: Extras.office.rev, layout: draft }); } catch (e) { /* storage full */ }
      };
      url.onchange = name.onchange = set; for (const i of [url, name]) i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
      l.append(el('span', '', '🔗'), url, name); p.append(l);
    }
  }

  // ---------- actions on the selected object ----------
  function turn() {
    if (drag && drag.o.t && C[drag.o.t].rot) { drag.o.r = ((drag.o.r || 0) + 1) % 4; return moveDrag(drag.last); }
    if (!sel || !sel.t || !C[sel.t].rot) return;
    for (const n of [1, 2, 3]) { const r = ((sel.r || 0) + n) % 4; if (fits(sel, { r })) return change(() => { if (r) sel.r = r; else delete sel.r; }); }
    toast('No room to turn it here');
  }
  function remove() {
    if (!sel) return; const o = sel, own = o.t ? null : claim(o);
    if (own) return toast(`This is ${own.name}'s desk. You can move it, but they have to give it up before you delete it.`);
    if (!o.t && draft.pods.filter(Boolean).length === 1) return toast('Keep at least one desk');
    sel = null; change(() => { if (o.t) draft.objects.splice(draft.objects.indexOf(o), 1); else draft.pods[draft.pods.indexOf(o)] = null; });
  }
  function copy() { const o = { ...sel }; delete o.link; delete o.label; sel = null; renderTools(); beginDrag(o, { clientX: innerWidth / 2, clientY: innerHeight / 2 }, true); drag.sticky = true; toast('Click where the copy should go'); }

  // ---------- picking and dragging ----------
  const world = (e) => ({ x: (cam.x + e.clientX / zoom) / T, y: (cam.y + e.clientY / zoom) / T });
  function pick(p) {
    const inside = (o, up = 0) => { const s = size(o); return p.x >= o.x && p.x < o.x + s.w && p.y >= o.y - up / T && p.y < o.y + s.h; };
    const of = (layer) => draft.objects.filter((o) => C[o.t].layer === layer && inside(o, C[o.t].tall));
    const area_ = (o) => size(o).w * size(o).h;
    return of('top').pop() || of(undefined).sort((a, b) => a.y - b.y).pop() || draft.pods.find((d) => d && inside(d, 20)) || of('wall').pop() || of('floor').sort((a, b) => area_(b) - area_(a)).pop() || null;
  }
  function beginDrag(o, e, isNew) {
    const p = world(e), s = size(o);
    drag = { o, isNew, from: { x: o.x, y: o.y, r: o.r }, gx: isNew ? s.w / 2 : p.x - o.x, gy: isNew ? s.h / 2 : p.y - o.y, sx: e.clientX, sy: e.clientY, last: e, live: !!isNew, over: false };
    if (isNew) moveDrag(e);
  }
  function moveDrag(e) {
    const d = drag, p = world(e), s = size(d.o), step = d.o.t && C[d.o.t].layer === 'top' ? 2 : 1; d.last = { clientX: e.clientX, clientY: e.clientY };
    if (!d.live) { if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return; d.live = true; Art.hide(d.o); Art.dirty({ ...d.from, ...s }); }
    if (d.isNew) { d.gx = s.w / 2; d.gy = s.h / 2; }
    d.o.x = Math.round((p.x - d.gx) * step) / step; d.o.y = Math.round((p.y - d.gy) * step) / step;
    d.over = e.clientX > 262 && e.clientY > 56; d.ok = fits(d.o, {});
  }
  function drop() {
    const d = drag, to = { x: d.o.x, y: d.o.y, r: d.o.r }; if (!d.live) { stopDrag(); return; }
    if (!d.ok) {
      const wall = d.o.t && C[d.o.t].layer === 'wall';
      toast(wall ? 'This one hangs on a wall. Drop it on a wall.' : 'Something is in the way there');
      if (d.isNew) { d.sticky = true; return; } // keep holding it so you can try again
      stopDrag(); return;
    }
    Object.assign(d.o, d.from); const { o, isNew } = d; drag = null; Art.hide(null);
    if (!isNew && to.x === o.x && to.y === o.y && to.r === o.r) return Art.dirty({ ...o, ...size(o) });
    sel = o;
    change(() => {
      Object.assign(o, to); if (!o.r) delete o.r;
      if (isNew && o.t) draft.objects.push(o);
      else if (isNew) { const i = draft.pods.indexOf(null); if (i >= 0) draft.pods[i] = o; else if (draft.pods.length < 60) draft.pods.push(o); }
    });
  }
  function stopDrag() { if (!drag) return; const d = drag; drag = null; Art.hide(null); if (!d.isNew) Object.assign(d.o, d.from); if (!d.o.r) delete d.o.r; Art.dirty(); }

  canvas.addEventListener('pointerdown', (e) => {
    if (!on || e.button) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    if (drag && drag.sticky) { moveDrag(e); drag.placing = true; return; }
    const o = pick(world(e)), flat = o && o.t && C[o.t].layer === 'floor';
    // Rugs cover big areas: click one first to select it, then drag it. Otherwise dragging moves the view.
    if (o && (!flat || o === sel)) { sel = o; renderTools(); beginDrag(o, e); } else pan = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, o };
  });
  addEventListener('pointermove', (e) => {
    if (!on) return;
    if (drag) moveDrag(e);
    else if (pan) {
      if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 4) pan.moved = true;
      if (pan.moved) { camOff.x = pan.cx - (e.clientX - pan.x) / zoom + innerWidth / (2 * zoom) - me.x; camOff.y = pan.cy - (e.clientY - pan.y) / zoom + innerHeight / (2 * zoom) - me.y; }
    }
    document.body.dataset.cur = drag || (pan && pan.moved) ? 'grabbing' : e.target === canvas ? (pick(world(e)) ? 'grab' : '') : '';
  });
  addEventListener('pointerup', (e) => {
    if (!on) return;
    if (pan) { if (!pan.moved) { sel = pan.o || null; renderTools(); } pan = null; return; }
    if (!drag) return;
    if (drag.sticky && !drag.placing) return;
    drag.placing = false;
    moveDrag(e);
    // Clicking an item in the panel (instead of dragging it) picks it up until you click on the map.
    if (drag.isNew && !drag.over) { drag.sticky = true; return; }
    drop();
  });
  addEventListener('pointercancel', () => { if (on) { stopDrag(); pan = null; } });
  // While editing, clicks on the map must not bounce your ball or send you walking.
  for (const n of ['click', 'dblclick']) addEventListener(n, (e) => { if (on && e.target === canvas) e.stopImmediatePropagation(); }, true);
  addEventListener('keydown', (e) => {
    if (!on || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); return e.shiftKey ? travel(redo, undo) : travel(undo, redo); }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); return travel(redo, undo); }
    if (e.ctrlKey || e.metaKey) return;
    if (k === 'r') turn(); else if (k === 'delete' || k === 'backspace') remove(); else if (k === 'escape') { stopDrag(); sel = null; renderTools(); }
  });

  // ---------- drawn over the map while editing ----------
  function overlay(c) {
    if (!on) return;
    const outline = (o, col, fill) => { const s = size(o); c.lineWidth = 2; c.strokeStyle = col; c.fillStyle = fill; c.beginPath(); c.roundRect(o.x * T, o.y * T, s.w * T, s.h * T, 6); c.fill(); c.stroke(); };
    if (sel && !(drag && drag.live)) { c.setLineDash([6, 4]); outline(sel, '#4a5bd4', 'rgba(74,91,212,.12)'); c.setLineDash([]); }
    if (drag && drag.live && drag.over) {
      outline(drag.o, drag.ok ? '#2fa36b' : '#d9434b', drag.ok ? 'rgba(47,163,107,.22)' : 'rgba(217,67,75,.28)');
      c.save(); c.globalAlpha = 0.88; if (drag.o.t) Art.drawObject(c, drag.o); else Art.drawPodPreview(c, drag.o, claim(drag.o)); c.restore();
    }
  }

  $('mapBtn').onclick = open;
  return { open, close, overlay, get on() { return on; } };
})();

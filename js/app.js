import { PartView, linkViews } from './viewer.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the five rule sets of the report (Section 3.1), plus a free-text request on top of a rule set
const RULES = {
  default: { label: 'Default', short: 'the components an artist edits', color: 'var(--c-default)',
    text: 'The parts an artist would edit separately: components, accessories, clothing layers. A part ends at a geometric seam.' },
  outfit: { label: 'Character customisation', short: 'the body and each garment', color: 'var(--c-outfit)',
    text: 'A body plus each separable piece of clothing and equipment. The body is one part; a garment ends at its own edge.' },
  rig: { label: 'Body + props', short: 'the body and what it carries (for rigging)', color: 'var(--c-rig)',
    text: 'The body with its close-fitting clothes as one part, apart from what it carries or what hangs from it: a weapon, a bag, a cape, a free-hanging skirt.' },
  print: { label: '3D printing', short: 'cut only where printing needs it', color: 'var(--c-print)',
    text: 'Pieces cut only where printing needs a cut: a thin protrusion at its root, a base, separately built components. A change of colour is not a boundary.' },
  articulate: { label: 'Articulation', short: 'the body and every part that moves', color: 'var(--c-articulate)',
    text: 'The main body plus every part that moves on its own on the real object: doors, drawers, lids, wheels, knobs.' },
  rigseg: { label: 'Rigging \u00b7 step 2', short: 'the body in the segments of a skeleton', color: 'var(--c-rig)',
    text: 'Step 2 of the rigging rules divides the body into the segments of a skeleton template: fifteen for a humanoid, twelve for a quadruped. A segment ends at a joint.' },
  text: { label: 'Free-text request', short: 'a request in plain words', color: 'var(--c-text)',
    text: 'A request in plain words, added to a rule set. It is given to the planner and to the painter and takes precedence over the rules.' },
};
const INPUT = { label: 'Input mesh', color: '#8a8f99' };

const site = await (await fetch('data/site.json', { cache: 'no-cache' })).json();
const C = site.cases || {};
const base = (id) => `cases/${id}/`;
const rule = (c) => RULES[c.kind] || RULES.default;
const partNames = (c) => (c.parts || []).map((p) => (typeof p === 'string' ? p : p.name));
const disp = (n) => String(n).replace(/^body - /, '');
const colorOf = (i) => ['#5B8FF9', '#F6903D', '#EC7FB3', '#61C96B', '#F2CB3C', '#A78BEE', '#F0625D', '#36BFC2', '#C08A5A', '#8AD4F5', '#B4DC5A', '#D96FCF',
  '#7C8CF8', '#F4A9A0', '#4FB58A', '#E0B84E', '#9AA7B8', '#C96A4A'][i % 18];

function chips(box, c, max = 40, cmap = null) {
  box.innerHTML = '';
  const names = partNames(c);
  names.slice(0, max).forEach((n, i) => {
    const ch = el('span', 'chip', `<i></i>${esc(disp(n))}`); ch.style.setProperty('--pc', colorOf(cmap && cmap[n] != null ? cmap[n] : i)); ch.dataset.i = i; box.appendChild(ch);
  });
  if (names.length > max) box.appendChild(el('span', 'chip more', `+${names.length - max}`));
}

/* ---------- reveal on scroll ---------- */
const rvIO = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); rvIO.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
const rv = (e) => { e.classList.add('rv'); rvIO.observe(e); return e; };
document.querySelectorAll('.sec h2, .sec .sec-lead, .paper-fig, .step, .abstract').forEach(rv);

/* ---------- rule key ---------- */
(function ruleKey() {
  const used = new Set(); (site.groups || []).forEach((g) => g.cases.forEach((id) => C[id] && used.add(C[id].kind)));
  const box = $('#rulekey');
  Object.entries(RULES).forEach(([k, r]) => {
    if (used.size && !used.has(k)) return;
    const d = el('div', 'rk', `<b>${r.label}</b><span>${r.text}</span>`); d.style.setProperty('--tc', r.color); box.appendChild(rv(d));
  });
})();

/* ---------- one asset, many decompositions ---------- */
const EXPAND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
function ruleCard(c, ids, asInput = false, cmap = null) {
  const r = asInput ? INPUT : rule(c);
  const card = el('div', 'rcard'); card.style.setProperty('--tc', r.color);
  const view = el('div', 'rview', '<div class="ph">loading…</div>');
  const body = el('div', 'rbody');
  body.appendChild(el('span', 'pill', esc(r.label)));
  if (asInput) {
    body.appendChild(el('div', 'rmeta', 'one fused surface'));
    body.appendChild(el('p', 'rtext', 'The asset as it arrives: a single textured mesh without parts.'));
  } else {
    body.appendChild(el('div', 'rmeta', `${partNames(c).length} parts`));
    if (c.user_text) body.appendChild(el('p', 'rquote', `“${esc(c.user_text)}”`));
    else body.appendChild(el('p', 'rtext', 'Rules: ' + esc(r.short) + '.'));
    if (c.joints) body.appendChild(el('label', 'slider jopen', '<span>Open</span><input type="range" min="0" max="100" value="0">'));
    if (c.plate) body.appendChild(el('div', 'seg pseg', '<button data-f="parts.glb" class="on">Assembled</button><button data-f="plate.glb">On the plate</button>'));
    const ch = el('div', 'chips'); chips(ch, c, 14, cmap); body.appendChild(ch);
    const open = el('button', 'ropen', EXPAND); open.title = 'Open in 3D'; open.onclick = () => openModal(c.id, ids, cmap); card.appendChild(open);
  }
  card.append(view, body);
  return { card, view, body };
}

(function groups() {
  const box = $('#groups');
  (site.groups || []).forEach((g) => {
    const ids = g.cases.filter((id) => C[id]);
    if (!ids.length) return;
    const root = rv(el('div', 'group'));
    root.id = 'grp-' + g.id;                                         // anchor for the links of the applications section
    const head = el('div', 'group-h');
    head.innerHTML = `<h3>${esc(g.title)}</h3><span class="rmeta">${ids.length} decomposition${ids.length > 1 ? 's' : ''} of one asset</span><span class="sp"></span>
      <label class="slider"><span>Explode</span><input type="range" min="0" max="100" value="0"></label>
      <label class="check"><input type="checkbox" checked><span>Auto-rotate</span></label>`;
    const rail = el('div', 'rail');
    const cards = [];
    const first = C[ids[0]];
    const cmap = {};                                                  // one colour per part name across the asset's cases
    ids.forEach((id) => partNames(C[id]).forEach((n) => { if (cmap[n] == null) cmap[n] = Object.keys(cmap).length; }));
    if (first.input) cards.push({ c: first, ...ruleCard(first, ids, true), input: true });
    ids.forEach((id) => cards.push({ c: C[id], ...ruleCard(C[id], ids, false, cmap) }));
    if (cards.length <= 3) rail.classList.add('few');
    rail.style.setProperty('--cols', cards.length <= 6 ? cards.length : Math.ceil(cards.length / 2));
    cards.forEach((k) => rail.appendChild(k.card));
    root.append(head, rail); box.appendChild(root);
    const slider = head.querySelector('input[type=range]'), auto = head.querySelector('input[type=checkbox]');
    let started = false;
    new IntersectionObserver(async (es, io) => {
      if (!es[0].isIntersecting || started) return;
      started = true; io.disconnect();
      const views = [];
      for (const k of cards) {
        const v = new PartView(k.view, { pad: 1.06 });
        k.v = v; views.push(v);
        v.load(base(k.c.id), { ...k.c, colorIndex: cmap }).then(async () => {
          k.view.querySelector('.ph')?.remove();
          if (k.input) await v.setMode('input', true);
          const js = k.body.querySelector('.jopen input');
          if (js && !k.input) { try { await v.loadJoints(await (await fetch(base(k.c.id) + 'joints.json')).json()); js.oninput = () => v.setOpen(js.value / 100); } catch (e) { /* none */ } }
        });
        if (!k.input) k.body.querySelectorAll('.pseg button').forEach((b) => { b.onclick = async () => {
          k.body.querySelectorAll('.pseg button').forEach((x) => x.classList.toggle('on', x === b));
          v.setExplode(0, true); await v.load(base(k.c.id), { ...k.c, colorIndex: cmap }, b.dataset.f); v.follow(views[0] === v ? views[1] || v : views[0]);
        }; });
        if (!k.input) {
          v.addEventListener('hover', (e) => k.body.querySelectorAll('.chip').forEach((ch) => ch.classList.toggle('hot', +ch.dataset.i === e.detail.index)));
          v.addEventListener('pick', () => openModal(k.c.id, ids, cmap));
        }
      }
      const link = linkViews(views, auto.checked);
      slider.oninput = () => views.forEach((v, i) => { if (!cards[i].input) v.setExplode(slider.value / 100); });
      auto.onchange = () => link.setAuto(auto.checked);
    }, { rootMargin: '500px' }).observe(root);
  });
})();

/* ---------- gallery ---------- */
(function gallery() {
  const ids = (site.gallery || []).filter((id) => C[id]);
  const cats = site.cats || [];
  const grid = $('#grid'), fbox = $('#filters'), more = $('#grid-more');
  let cur = 'all', shown = 48;
  const list = () => ids.filter((id) => cur === 'all' || C[id].cat === cur);
  $('#gallery-count').textContent = `${ids.length} assets`;
  const count = (k) => (k === 'all' ? ids.length : ids.filter((id) => C[id].cat === k).length);
  [['all', 'All'], ...cats].forEach(([k, label]) => {
    if (!count(k)) return;
    const b = el('button', 'fbtn' + (k === cur ? ' on' : ''), `${label}<span>${count(k)}</span>`);
    b.onclick = () => { cur = k; shown = 48; [...fbox.children].forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    fbox.appendChild(b);
  });
  function draw() {
    const l = list();
    grid.innerHTML = '';
    l.slice(0, shown).forEach((id) => {
      const c = C[id]; const r = rule(c);
      const card = el('div', 'card');
      card.innerHTML = `${c.kind && c.kind !== 'default' ? `<span class="tag" style="--tc:${r.color}">${esc(r.label)}</span>` : ''}
        <img class="p-parts" src="${base(id)}poster.webp" alt="${esc(c.title)}: parts" loading="lazy">
        ${c.input ? `<img class="p-in" src="${base(id)}poster_in.webp" alt="${esc(c.title)}: input" loading="lazy">` : ''}
        <div class="card-b"><b>${esc(c.title)}</b><span>${c.npieces ? c.npieces + ' pieces' : partNames(c).length + ' parts'}</span></div>`;
      card.onclick = () => openModal(id, l, null, true);
      grid.appendChild(card);
    });
    more.hidden = l.length <= shown;
  }
  more.onclick = () => { shown += 48; draw(); };
  draw();
})();

/* ---------- modal viewer ---------- */
let mview = null, mlist = [], mcur = null, mfile = 'parts.glb', mcmap = null, mpieces = false;
const modal = $('#modal');
async function openModal(id, list, cmap = null, pieces = false) {
  mlist = list && list.length ? list : [id]; mcur = id; mcmap = cmap; mpieces = pieces;
  const meta = () => ({ ...c, ...(cmap ? { colorIndex: cmap } : {}), ...(pieces ? { pieces: true } : {}) });
  const c = C[id]; const r = rule(c);
  modal.hidden = false; document.body.style.overflow = 'hidden';
  if (!mview) {
    mview = new PartView($('#modal-view'), { zoom: true, autoRotate: true, pad: 1.1 });
    mview.addEventListener('hover', (e) => {
      const tip = $('#modal-tip'); const i = e.detail.index;
      document.querySelectorAll('#m-parts .pitem, #m-parts .pswatch').forEach((p) => p.classList.toggle('hot', +p.dataset.i === (mpieces ? i : partNames(C[mcur]).indexOf(e.detail.name))));
      tip.hidden = i < 0 || mpieces; if (i >= 0) tip.textContent = disp(e.detail.name);
    });
    $('#modal-view').addEventListener('pointermove', (e) => {
      const b = $('#modal-view').getBoundingClientRect(); const tip = $('#modal-tip');
      tip.style.left = (e.clientX - b.left) + 'px'; tip.style.top = (e.clientY - b.top) + 'px';
    });
  }
  $('#m-pill').textContent = r.label; $('#m-pill').style.setProperty('--tc', r.color);
  $('#m-title').textContent = c.title;
  $('#m-rule').textContent = r.text;
  const q = $('#m-quote'); q.hidden = !c.user_text; q.textContent = c.user_text ? `“${c.user_text}”` : '';
  $('#m-explode').value = 0; $('#m-open').value = 0; $('#m-open-wrap').hidden = true;
  $('#m-count').textContent = pieces ? (c.npieces ? `${c.npieces} pieces` : '') : `${partNames(c).length} parts`;
  const modeBtns = [...document.querySelectorAll('#m-mode button')];
  modeBtns.forEach((b) => { b.classList.toggle('on', b.dataset.mode === 'parts'); b.hidden = (b.dataset.mode === 'input' && !c.input) || (b.dataset.mode === 'plate' && !c.plate); });
  mfile = 'parts.glb';
  const pl = $('#m-parts'); pl.innerHTML = ''; pl.classList.toggle('sw', pieces);
  $('#m-rule').hidden = pieces;
  const fillList = () => {
    pl.innerHTML = '';
    if (pieces) {
      $('#m-count').textContent = `${mview.parts.length} pieces`;
      mview.parts.forEach((p, k) => {
        const b = el('button', 'pswatch'); b.style.setProperty('--pc', p.color); b.dataset.i = k; b.title = 'hide / show';
        b.onmouseenter = () => mview.setHover(k); b.onmouseleave = () => mview.setHover(-1);
        b.onclick = () => { mview.togglePart(k); b.classList.toggle('off', mview.parts[k].hidden); };
        pl.appendChild(b);
      });
      return;
    }
    partNames(c).forEach((n, i) => {
      const b = el('button', 'pitem', `<i></i>${esc(disp(n))}`); b.style.setProperty('--pc', colorOf(cmap && cmap[n] != null ? cmap[n] : i)); b.dataset.i = i;
      b.onmouseenter = () => mview.setHover(mview.parts.findIndex((p) => p.name === n));
      b.onmouseleave = () => mview.setHover(-1);
      b.onclick = () => { const k = mview.parts.findIndex((p) => p.name === n); mview.togglePart(k); b.classList.toggle('off', mview.parts[k]?.hidden); };
      pl.appendChild(b);
    });
  };
  if (!pieces) fillList();
  $('#m-prev').disabled = $('#m-next').disabled = mlist.length < 2;
  history.replaceState(null, '', `#case=${id}`);
  mview.setExplode(0, true); mview.setOpen(0, true);
  await mview.load(base(id), meta());
  if (mcur !== id) return;
  if (pieces) fillList();
  await mview.setMode('parts', true); mview.resetCamera(); mview.setAutoRotate($('#m-rot').checked);
  if (c.joints) {
    try { const j = await (await fetch(base(id) + 'joints.json')).json(); await mview.loadJoints(j); $('#m-open-wrap').hidden = !mview.joints.length; } catch (e) { /* no joints */ }
  }
}
function closeModal() { modal.hidden = true; document.body.style.overflow = ''; mcur = null; history.replaceState(null, '', location.pathname + location.search); if (mview) mview.setAutoRotate(false); }
const stepModal = (d) => { if (mlist.length < 2) return; const i = mlist.indexOf(mcur); openModal(mlist[(i + d + mlist.length) % mlist.length], mlist, mcmap, mpieces); };
$('#modal-x').onclick = closeModal;
modal.addEventListener('pointerdown', (e) => { if (e.target === modal) closeModal(); });
$('#m-prev').onclick = () => stepModal(-1); $('#m-next').onclick = () => stepModal(1);
document.addEventListener('keydown', (e) => { if (modal.hidden) return; if (e.key === 'Escape') closeModal(); if (e.key === 'ArrowLeft') stepModal(-1); if (e.key === 'ArrowRight') stepModal(1); });
$('#m-explode').oninput = (e) => mview.setExplode(e.target.value / 100);
$('#m-open').oninput = (e) => mview.setOpen(e.target.value / 100);
$('#m-rot').onchange = (e) => mview.setAutoRotate(e.target.checked);
$('#m-reset').onclick = () => mview.resetCamera();
$('#m-all').onclick = () => { mview.showAll(); document.querySelectorAll('#m-parts .pitem, #m-parts .pswatch').forEach((p) => p.classList.remove('off')); };
document.querySelectorAll('#m-mode button').forEach((b) => { b.onclick = async () => {
  document.querySelectorAll('#m-mode button').forEach((x) => x.classList.toggle('on', x === b));
  const mode = b.dataset.mode, c = C[mcur];
  if (mode !== 'parts') { $('#m-explode').value = 0; mview.setExplode(0); }
  const want = mode === 'plate' ? 'plate.glb' : 'parts.glb';
  if (want !== mfile) { mfile = want; mview.setExplode(0, true); await mview.load(base(c.id), { ...c, ...(mcmap ? { colorIndex: mcmap } : {}), ...(mpieces ? { pieces: true } : {}) }, want); mview.resetCamera(); }
  mview.setMode(mode === 'input' ? 'input' : 'parts', want === 'plate.glb');
}; });
window.__openCase = openModal;

/* ---------- applications ---------- */
(function apps() {
  const liveRow = (title, sub, ids, kind) => {
    ids = (ids || []).filter((id) => C[id]);
    if (!ids.length) return;
    const box = $('#apps-live');
    box.appendChild(rv(el('div', 'live-h', `<h3>${title}</h3><span class="rmeta">${sub}</span>`)));
    const row = el('div', 'live'); box.appendChild(row);
    ids.forEach((id) => {
      const c = C[id];
      const card = rv(el('div', 'lcard')); card.style.setProperty('--tc', RULES[kind].color);
      const view = el('div', 'rview');
      const ctl = kind === 'articulate' ? '<label class="slider"><span>Open</span><input type="range" min="0" max="100" value="0"></label>'
        : '<div class="seg pseg"><button data-f="parts.glb" class="on">Assembled</button><button data-f="plate.glb">On the plate</button></div>';
      const lb = el('div', 'lb', `<b>${esc(c.title)} <span class="rmeta">&middot; ${partNames(c).length} ${kind === 'print' ? 'pieces' : 'parts'}</span></b>${ctl}`);
      const open = el('button', 'ropen', EXPAND); open.onclick = () => openModal(id, ids);
      card.append(open, view, lb); row.appendChild(card);
      let started = false;
      new IntersectionObserver(async (es, io) => {
        if (!es[0].isIntersecting || started) return; started = true; io.disconnect();
        const v = new PartView(view, { az: 32, elev: 14, pad: 1.12, autoRotate: kind === 'print' });
        await v.load(base(id), c);
        if (kind === 'articulate') {
          try { await v.loadJoints(await (await fetch(base(id) + 'joints.json')).json()); } catch (e) { /* none */ }
          const s = lb.querySelector('input'); s.oninput = () => v.setOpen(s.value / 100);
          let user = false; s.addEventListener('pointerdown', () => { user = true; });
          for (let k = 0; k < 2 && !user; k++) { v.setOpen(1); s.value = 100; await sleep(2400); if (user) break; v.setOpen(0); s.value = 0; await sleep(1900); }
        } else {
          lb.querySelectorAll('.pseg button').forEach((b) => { b.onclick = async () => {
            lb.querySelectorAll('.pseg button').forEach((x) => x.classList.toggle('on', x === b));
            await v.load(base(id), c, b.dataset.f); v.resetCamera();
          }; });
        }
      }, { rootMargin: '300px' }).observe(card);
    });
  };
  liveRow('Articulation, live', 'parts and joints as delivered; drag a slider to move every joint through its range', site.apps && site.apps.articulation, 'articulate');
  liveRow('3D printing, live', 'print pieces as delivered; lay them on the bed in the pose the flow chose for each', site.apps && site.apps.print, 'print');
  const figs = [
    ['articulate', 'Articulation', 'Under the articulation rules, the flow proposes a joint for every moving part: its type, axis and range. Candidate axes are measured on the geometry of the part, a multimodal LLM picks among them, and every joint is checked on the geometry. The output is a URDF over the part meshes.',
      'On Lightwheel, from the watertight outer surface: <b>67.8%</b> of joints found and <b>60.0%</b> succeed (Particulate: 33.9% / 21.7%); axis error <b>3.6&deg;</b> against 18.4&deg;.', null, 0, 0, ['#grp-roadster', 'Open the doors in 3D: sports car']],
    ['rig', 'Rigging', 'The rigging flow keeps the skeleton of a learned rigger and corrects its skinning weights with the parts: a carried object moves as one piece with the bone that carries it, and weights no longer leak between parts that lie close together without belonging together.',
      'Wings, staffs and weapons keep their shape under motion; torn faces where a skirt meets the leg almost disappear.', 'img/fig_rig.jpg', 2388, 1566],
    ['print', '3D printing', 'Under the 3D-print rules the pieces are cut from the input surface along the label borders and capped, so that each piece is watertight. Each piece is laid on the bed in a stable pose that needs the least support while keeping support marks off the surfaces seen from the front.',
      'Pieces are exported as STL files; a coloured 3MF holds the assembled model.', null, 0, 0, ['#grp-goblin', 'See the pieces on the plate in 3D: goblin']],
    ['default', 'Export: UV charts that follow the parts', 'The parts are simplified to a face budget, unwrapped part by part into one shared atlas, and baked from the textures of the input. Every chart of the atlas belongs to one part, so a part can be re-textured on its own.',
      'Shown: the crown of a helmet and the spikes of a mace re-textured through their own regions of the atlas.', 'img/fig_uv.jpg', 2400, 1283],
    ['default', 'Export: simplification and quads', 'Parts can be exported as quad meshes, remeshed part by part or as one surface in which the smoothed part borders act as feature lines.',
      'With our parts the part border is a chain of mesh edges; in the asset simplified as a whole, triangles cross the border.', 'img/fig_quad.jpg', 2400, 1308],
  ];
  const box = $('#apps-figs');
  const mini = el('div', 'apps-mini');                              // cards without a figure: two side by side, each linked to a live example above
  figs.forEach(([k, title, text, num, img, w, h, link]) => {
    const g = link && (site.groups || []).some((x) => '#grp-' + x.id === link[0]);
    const a = rv(el('article', 'app' + (img ? '' : ' app-noimg')));
    a.innerHTML = `<div class="app-t"><span class="pill" style="--tc:${RULES[k].color}">${esc(title.split(':')[0])}</span><h3>${esc(title)}</h3><p>${text}</p><div class="num">${num}</div>` +
      (g ? `<a class="btn btn-sm btn-ghost app-link" href="${link[0]}">${esc(link[1])} &uarr;</a>` : '') + '</div>' +
      (img ? `<div class="app-f"><img src="${img}" width="${w}" height="${h}" alt="${esc(title)}" loading="lazy"></div>` : '');
    (img ? box : mini).appendChild(a);
  });
  if (mini.children.length) box.prepend(mini);
})();

/* ---------- misc ---------- */
$('#bib-copy').onclick = async () => {
  const b = $('#bib-copy');
  try { await navigator.clipboard.writeText($('#bib').textContent); b.textContent = 'Copied'; } catch (e) { const s = getSelection(); s.selectAllChildren($('#bib')); b.textContent = 'Selected'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1600);
};
const m = location.hash.match(/^#case=([\w-]+)/);
if (m && C[m[1]]) { const g = site.gallery && site.gallery.includes(m[1]); openModal(m[1], g ? site.gallery : [m[1]], null, !!g); }
document.documentElement.dataset.ready = '1';

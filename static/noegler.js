// ─── State ────────────────────────────────────────────────────────────────────
let maskiner = [], templates = [], skiltTemplates = [], fonts = {};
let fontsInfo = { fonte: [], navne: {} };   // alle fonte inkl. skjulte/gamle id'er
let materialer = [];                          // materiale-profiler (messing, plast …)
let redigerTemplateId = null, redigerSkiltTemplateId = null;
let gridSlots = [];
let currentTab = 't-basis';

// ─── Init ─────────────────────────────────────────────────────────────────────
async function initDropdowns() {
  maskiner  = await api('/api/maskiner');
  templates = await api('/api/templates');
  skiltTemplates = await api('/api/skilt-templates');
  fonts = await api('/api/fonts');
  try { fontsInfo = await api('/api/fonts/info'); } catch (e) { /* ældre server: kun navne */ }
  try { materialer = await api('/api/materialer'); } catch (e) { materialer = []; }
  const tmat = $('t-materiale');
  if (tmat) tmat.innerHTML = '<option value="">Egne værdier (herunder)</option>' +
    materialer.map((m) => `<option value="${m.id}">${esc(m.navn)}</option>`).join('');

  const jtempl = document.getElementById('job-template');
  jtempl.innerHTML = templates.map(t => `<option value="${t.id}" data-maskine="${t.maskine_id||''}">${esc(t.navn)}</option>`).join('');
  // Husk sidst brugte template og maskine
  const sidst = lsGet('sidst_template');
  if (sidst && jtempl.querySelector(`option[value="${sidst}"]`)) {
    jtempl.value = sidst;
  }

  const jmask = document.getElementById('job-maskine');
  jmask.innerHTML = maskiner.map(m => `<option value="${m.id}">${esc(m.navn)} (${esc(m.model)})</option>`).join('');
  const sm = lsGet('sidst_maskine');
  if (sm && jmask.querySelector(`option[value="${sm}"]`)) jmask.value = sm;
  opdaterTemplateMaskine();   // template's standardmaskine har forrang

  const smask = document.getElementById('skilt-maskine');
  const forrigeSkiltMaskine = smask.value || lsGet('sidst_skilt_maskine');
  // Skilte graveres som G-code → kun S5-maskiner kan bruges (CIPHER/S3 forstår ikke programmet)
  smask.innerHTML = maskiner.filter(m => m.protokol === 'gcode').map(m => `<option value="${m.id}">${esc(m.navn)}</option>`).join('');
  if (forrigeSkiltMaskine && smask.querySelector(`option[value="${forrigeSkiltMaskine}"]`)) smask.value = forrigeSkiltMaskine;
  opdaterMaskineAdvarsler();

  const stvalg = document.getElementById('skilt-template-valg');
  stvalg.innerHTML = '<option value="">Vælg template...</option>' +
    skiltTemplates.map(t => `<option value="${t.id}">${esc(t.navn)}</option>`).join('');

  const tmask = document.getElementById('t-maskine');
  tmask.innerHTML = '<option value="">Valgfri</option>' + maskiner.map(m => `<option value="${m.id}">${esc(m.navn)}</option>`).join('');

  const stmask = document.getElementById('st-maskine');
  stmask.innerHTML = '<option value="">Valgfri</option>' + maskiner.map(m => `<option value="${m.id}">${esc(m.navn)}</option>`).join('');

  // Udfyld nøgle-template font-dropdowns dynamisk fra font-listen (så de
  // matcher de faktisk understøttede skrifttyper). '' = brug fælles font.
  const fontOpts = '<option value="">← Fælles font</option>' + fontOptgrupper();
  ['t-mark-font','t-sys-font','t-loebe-font','t-ekstra-font'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = fontOpts;
  });
}

// Fonte grupperet til <select> (skjulte dubletter vises ikke i menuen).
function fontOptgrupper() {
  const synlige = (fontsInfo.fonte || []).filter((f) => !f.skjult);
  if (!synlige.length) return Object.entries(fonts).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
  const grupper = {};
  synlige.forEach((f) => (grupper[f.gruppe] = grupper[f.gruppe] || []).push(f));
  return Object.entries(grupper).map(([g, fs]) =>
    `<optgroup label="${esc(g)}">${fs.map((f) => `<option value="${esc(f.id)}">${esc(f.navn)}</option>`).join('')}</optgroup>`).join('');
}
// Sæt en font-<select>. Bruger templaten en skjult/ældre font, tilføjes den som
// valg — ellers ville en gem stille skifte fonten ud.
function saetFontValg(id, v) {
  const el = $(id);
  if (!el) return;
  v = v || '';
  if (v && ![...el.options].some((o) => o.value === v)) {
    const navn = (fontsInfo.navne && fontsInfo.navne[v]) || (fonts && fonts[v]) || v;
    el.insertAdjacentHTML('beforeend', `<option value="${esc(v)}">${esc(navn)} (ældre)</option>`);
  }
  el.value = v;
}
// Materiale valgt → dets værdier vises (låst) i templatens felter.
const MAT_FELTER = [['t-fxy', 'feed_xy'], ['t-fz', 'feed_z'], ['t-rpm', 'spindle_rpm'], ['t-zop', 'z_op_mm'],
                    ['t-prox', 'prox_offset_mm'], ['t-zinde', 'z_loeft_inde_mm'], ['t-fraeser', 'fraeser_bredde_mm']];
function anvendMateriale() {
  const sel = $('t-materiale');
  if (!sel) return;
  const m = materialer.find((x) => String(x.id) === sel.value);
  MAT_FELTER.forEach(([id, k]) => { const e = $(id); if (!e) return; if (m) e.value = m[k] ?? ''; e.disabled = !!m; });
  $('t-materiale-info').textContent = m
    ? `${m.navn}${m.fraeser ? ' · ' + m.fraeser : ''} — hastighed, dybde og fræser kommer fra materialet (ret dem under Nøgler → Materialer).`
    : 'Templaten bruger sine egne værdier herunder. Vælg et materiale for at bruge dets hastighed, dybde og fræser.';
}
function saetMateriale(id) {
  const sel = $('t-materiale');
  if (!sel) return;
  const v = id == null ? '' : String(id);
  if (v && ![...sel.options].some((o) => o.value === v)) {
    sel.insertAdjacentHTML('beforeend', `<option value="${esc(v)}">Materiale #${esc(v)} (findes ikke længere)</option>`);
  }
  sel.value = v;
  anvendMateriale();
}
function talEllerTom(id) { const e = $(id); return e && e.value !== '' && !isNaN(+e.value) ? +e.value : null; }

function fontVisningsnavn(k) { return (fontsInfo.navne && fontsInfo.navne[k]) || (fonts && fonts[k]) || k || 'Block'; }

// ─── Nyt nøgle-job ────────────────────────────────────────────────────────────
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

function opdaterTemplateMaskine() {
  const sel = $('job-template');
  const opt = sel.options[sel.selectedIndex];
  const mid = opt ? opt.dataset.maskine : '';
  if (mid) $('job-maskine').value = mid;
  return !!mid;
}

function opdaterJobFelter() {
  opdaterTemplateMaskine();
  const tmpl = templates.find(t => t.id == +$('job-template').value);
  const container = $('job-felter-container');
  if (!tmpl) { container.innerHTML = ''; opdaterPladeVisning(); return; }

  // Alt der stammer fra databasen (felt-navne) escapes — templates kan have vilkårlige navne.
  const felt = (navn, def, id, extra = '') =>
    `<div><label for="${id}">${esc(navn || def)}</label><input id="${id}" autocomplete="off" ${extra}></div>`;
  const feltDefs = [
    { pos: tmpl.markering_position || 1, render: () => tmpl.markering_aktiv ? felt(tmpl.markering_navn, 'Markering', 'job-type') : '' },
    { pos: tmpl.system_position || 2,    render: () => tmpl.system_aktiv    ? felt(tmpl.system_navn, 'System nr', 'job-system') : '' },
    { pos: tmpl.ekstra_position || 4,    render: () => tmpl.ekstra_aktiv    ? felt(tmpl.ekstra_navn, 'Ekstra', 'job-ekstra') : '' },
    { pos: tmpl.loebe_position || 3, render: () => {
      if (!tmpl.loebe_aktiv) return `<div><label for="job-antal">Antal emner</label><input id="job-antal" type="number" inputmode="numeric" value="1" min="1" oninput="opdaterPladeVisning()"></div>`;
      const ln = esc(tmpl.loebe_navn || 'Løbenr');
      let h = `<div><label for="job-fra">${ln} fra</label><input id="job-fra" type="number" inputmode="numeric" value="1" min="1" oninput="opdaterPladeVisning()"></div>`;
      h    += `<div><label for="job-til">${ln} til</label><input id="job-til" type="number" inputmode="numeric" value="20" min="1" oninput="opdaterPladeVisning()"></div>`;
      if (tmpl.loebe_prefix_aktiv) h += `<div><label for="job-prefix">Prefix</label><input id="job-prefix" placeholder="f.eks. S"></div>`;
      if (tmpl.loebe_suffix_aktiv) h += `<div><label for="job-suffix">Suffix</label><input id="job-suffix"></div>`;
      return h;
    }},
  ].sort((a, b) => a.pos - b.pos);

  container.innerHTML = feltDefs.map(f => f.render()).join('');
  opdaterPladeVisning();
}

// Fordeling på plader — samme regneregel som serveren (create_batch).
function pladeFordeling(antal, start, N) {
  const foerste = N - start + 1;
  if (foerste <= 0 || antal <= 0) return [];
  if (antal <= foerste) return [antal];
  const res = [foerste];
  let rest = antal - foerste;
  while (rest > 0) { res.push(Math.min(N, rest)); rest -= N; }
  return res;
}

function jobTal() {
  const tmpl = templates.find(t => t.id == +$('job-template').value);
  if (!tmpl) return null;
  const num = (id, d) => { const el = $(id); return el && el.value !== '' ? Math.floor(+el.value) : d; };
  const antal = tmpl.loebe_aktiv ? num('job-til', 1) - num('job-fra', 1) + 1 : num('job-antal', 1);
  return { tmpl, antal, start: Math.max(1, num('job-startslot', 1)) };
}

function opdaterPladeVisning() {
  const wrap = $('plade-wrap'), svg = $('plade-svg'), op = $('job-opsummering'), knap = $('job-send');
  if (!wrap) return;
  const t = jobTal();
  let slots = [];
  try { slots = t ? (JSON.parse(t.tmpl.grid_json).slots || []) : []; } catch (e) {}
  if (!t || !slots.length) { wrap.style.display = 'none'; if (knap) knap.disabled = !t; return; }
  wrap.style.display = 'block';

  const N = slots.length, zw = +t.tmpl.zone_bredde_mm || 18, zh = +t.tmpl.zone_hoejde_mm || 8;
  const plader = pladeFordeling(t.antal, t.start, N);
  let fejl = '';
  if (!(t.antal > 0)) fejl = 'Slutnummeret skal være større end eller lig med startnummeret.';
  else if (t.start > N) fejl = `Start slot ${t.start} findes ikke — pladen har ${N} slots.`;
  knap.disabled = !!fejl;

  const brugt = fejl ? 0 : plader[0];
  // Skematisk plade: slots sidder på deres rigtige positioner, men tegnes som læsbare felter
  // (de fysiske graveringszoner er ca. 18×8 mm og ville blive frimærker).
  const xs = slots.map(s => +s.x), ys = slots.map(s => +s.y);
  const trin = (arr) => { const u = [...new Set(arr.map(v => Math.round(v * 10) / 10))].sort((p, q) => p - q); return u.length > 1 ? Math.min(...u.slice(1).map((v, i) => v - u[i])) : null; };
  const tw = Math.max(zw, (trin(xs) || zw * 2) * 0.8), th = Math.max(zh, (trin(ys) || zh * 2) * 0.72);
  const cx = (s) => +s.x + zw / 2, cy = (s) => +s.y + zh / 2;
  const x0 = Math.min(...slots.map(cx)) - tw / 2 - 3, y0 = Math.min(...slots.map(cy)) - th / 2 - 3;
  const bw = Math.max(...slots.map(cx)) + tw / 2 + 3 - x0, bh = Math.max(...slots.map(cy)) + th / 2 + 3 - y0;
  svg.setAttribute('viewBox', `${x0} ${y0} ${bw} ${bh}`);
  const fs = th * 0.42;
  svg.innerHTML = slots.map((s, i) => {
    const bruger = i >= t.start - 1 && i < t.start - 1 + brugt;
    return `<rect class="slot ${bruger ? 'brug' : ''}" x="${cx(s) - tw / 2}" y="${cy(s) - th / 2}" width="${tw}" height="${th}" rx="${th * 0.14}"/>` +
      `<text class="slot-nr" x="${cx(s)}" y="${cy(s)}" font-size="${fs}" style="${bruger ? 'fill:#fff;font-weight:700' : ''}">${esc(s.nr ?? i + 1)}</text>`;
  }).join('');

  op.innerHTML = fejl
    ? `<span style="color:var(--fejl)">${esc(fejl)}</span>`
    : `<b>${t.antal}</b> ${t.antal === 1 ? 'nøgle' : 'nøgler'} → <b>${plader.length}</b> ${plader.length === 1 ? 'plade' : 'plader'} (${plader.join(' + ')})` +
      (plader.length > 1 ? ` <span class="muted">· plade 2 og frem venter på hold, til du frigiver dem</span>` : '');
}

async function sendJob() {
  const status = $('job-status');
  const t = jobTal();
  if (!t) { toast('Vælg en template først', 'advarsel'); return; }
  if (t.antal > 200 && !confirm(`Du er ved at oprette ${t.antal} nøgler. Er det rigtigt?`)) return;
  status.textContent = 'Tjekker…';
  const getVal = (id) => { const el = $(id); return el ? el.value.trim() : ''; };
  const getNum = (id, def) => { const el = $(id); return el && el.value !== '' ? +el.value : def; };
  const body = {
    template_id: $('job-template').value,
    maskine_id:  $('job-maskine').value,
    type_felt:   getVal('job-type').toUpperCase(),
    system_nr:   getVal('job-system').toUpperCase(),
    ekstra_tekst: getVal('job-ekstra').toUpperCase(),
    loebe_fra:    getNum('job-fra', 1),
    loebe_til:    getNum('job-til', 1),
    loebe_prefix: getVal('job-prefix'),
    loebe_suffix: getVal('job-suffix'),
    antal:        getNum('job-antal', 1),
    navn:        getVal('job-navn') || null,
    start_slot:  getNum('job-startslot', 1) || 1,
  };
  // Passer teksterne i zonen med templatens skrifttyper? (Opretter intet.)
  let tjek = null;
  try { tjek = await api('/api/batches/tjek', 'POST', body); } catch (e) { tjek = null; }
  if (tjek && ((tjek.fejl || []).length || (tjek.advarsler || []).length)) {
    const linjer = [...(tjek.fejl || []), ...(tjek.advarsler || [])].map((x) => '• ' + x).join('\n');
    const overskrift = (tjek.fejl || []).length ? 'Teksten passer ikke i nøglens zone:' : 'Tjek lige:';
    if (!confirm(`${overskrift}\n${linjer}\n\nOpret ordren alligevel?`)) { status.textContent = ''; return; }
  }
  status.textContent = 'Sender…';
  try {
    const res = await api('/api/batches', 'POST', body);
    if (res.ok) {
      status.textContent = '';
      toast(`${res.jobs} nøgler lagt i køen (${res.batches} ${res.batches === 1 ? 'plade' : 'plader'})`, 'ok',
            { tekst: 'Se kø', fn: () => gaaTil('koe-noegler') });
    } else {
      status.textContent = '';
      toast(res.fejl || 'Kunne ikke oprette jobbet', 'fejl');
    }
  } catch (e) { status.textContent = ''; toast('Kunne ikke sende — ingen forbindelse?', 'fejl'); }
}

// ─── Jobkøer ──────────────────────────────────────────────────────────────────
const STATUS_TEKST = { pending: 'Afventer', running: 'Sender…', done: 'Sendt', fejl: 'Fejl', 'on-hold': 'Venter på plade' };
function statusBadge(st, fejl, kode) {
  const tip = st === 'done' ? 'Programmet er sendt til maskinen' : (st === 'on-hold' ? 'Frigiv når pladen er skiftet' : '');
  let ekstra = '';
  if (fejl) {
    if (st === 'fejl') {
      ekstra = `<div class="fejltekst">${esc(fejl)}</div>`;
      if (kode === 'forbindelse') ekstra += '<div class="notetekst">Intet blev sendt — sikkert at prøve igen.</div>';
    } else {
      ekstra = `<div class="notetekst">${esc(fejl)}</div>`;   // fx »Prøver igen om 5 s (forsøg 2 af 3)«
    }
  }
  return `<span class="badge badge-${esc(st)}" title="${esc(tip)}">${esc(STATUS_TEKST[st] || st)}</span>` + ekstra;
}
// Viser/skjuler »Prøv igen«-knappen når der er jobs der fejlede fordi maskinen ikke kunne nås
function visGentagForbindelse(rows, knapId) {
  const n = rows.filter(r => r.status === 'fejl' && r.fejl_kode === 'forbindelse').length;
  const b = $(knapId);
  if (!b) return;
  b.style.display = n ? '' : 'none';
  b.textContent = `↻ Prøv ${n} ${n === 1 ? 'job' : 'jobs'} igen (maskinen kunne ikke nås)`;
}
async function gentagForbindelsesfejl() {
  const r = await api('/api/jobkoe/gentag-fejlede', 'POST', {});
  if (r.ok) toast(`${r.noegler + r.skilte} ${r.noegler + r.skilte === 1 ? 'job' : 'jobs'} sat tilbage i køen`, 'ok');
  else toast(r.fejl || 'Kunne ikke sætte jobs tilbage', 'fejl');
  hentBatches(); hentSkilteKoe();
}
function koeOpdateret() { const el = $('koe-opdateret'); if (el) el.textContent = 'opdateret ' + new Date().toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }

let skilteKoeRows = [];

async function hentSkilteKoe() {
  const tbody = $('skilte-koe-tabel');
  try {
    const rows = await api('/api/skilte');
    skilteKoeRows = rows;
    visGentagForbindelse(rows, 'gentag-forb-skilte');
    tbody.innerHTML = rows.length === 0
      ? `<tr><td colspan="7" class="tomt"><span class="stor">🏷️</span>Ingen skilte i køen.<br><button class="btn btn-secondary btn-sm mt" onclick="gaaTil('skilte')">Lav et nyt skilt</button></td></tr>`
      : rows.map(r => {
          let tekst = '';
          try { tekst = JSON.parse(r.linjer_json).map(l => l.tekst).filter(Boolean).join(' / '); } catch (e) {}
          return `<tr>
            <td class="m-skjul" data-label="ID">#${r.id}</td>
            <td data-label="Tekst"><b>${esc(tekst || r.navn)}</b></td>
            <td class="m-skjul" data-label="Størrelse">${r.skilt_bredde_mm}×${r.skilt_hoejde_mm} mm</td>
            <td data-label="Maskine">${esc(r.maskine_navn)}</td>
            <td data-label="Status">${statusBadge(r.status, r.fejl_besked, r.fejl_kode)}</td>
            <td data-label="Oprettet">${relTid(r.oprettet)}</td>
            <td class="act">
              ${r.status === 'fejl' ? `<button class="btn btn-secondary btn-sm" onclick="gentagSkilt(${r.id}, '${esc(r.fejl_kode || '')}')">↻ Gentag</button>` : ''}
              <button class="btn btn-ghost btn-sm" onclick="skilteLavIgen(${r.id})" title="Åbn med samme tekst og layout i Nyt skilt">⎘ Lav igen</button>
              ${r.status === 'pending' ? `<button class="btn btn-danger btn-sm" onclick="annullerSkilt(${r.id})">Annuller</button>` : ''}
            </td></tr>`;
        }).join('');
    koeOpdateret();
  } catch (e) { tbody.innerHTML = `<tr><td colspan="7" class="tomt">Kunne ikke hente køen — <a href="#" onclick="hentSkilteKoe();return false;">prøv igen</a></td></tr>`; }
}

async function hentBatches() {
  const tbody = $('batch-tabel');
  try {
    const rows = await api('/api/batches');
    visGentagForbindelse(rows, 'gentag-forb-noegler');
    tbody.innerHTML = rows.length === 0
      ? `<tr><td colspan="10" class="tomt"><span class="stor">🔑</span>Ingen nøgle-jobs i køen.<br><button class="btn btn-secondary btn-sm mt" onclick="gaaTil('nyt-job')">Opret et nøgle-job</button></td></tr>`
      : rows.map(r => `<tr>
          <td class="m-skjul" data-label="ID">#${r.id}</td>
          <td data-label="Navn"><b>${esc(r.navn)}</b></td>
          <td class="m-skjul" data-label="Template">${esc(r.template_navn)}</td>
          <td data-label="Maskine">${esc(r.maskine_navn)}</td>
          <td class="m-skjul" data-label="Markering">${esc(r.type_felt) || '—'}</td>
          <td class="m-skjul" data-label="System">${esc(r.system_nr) || '—'}</td>
          <td data-label="Løbenr">${r.loebe_fra}–${r.loebe_til}</td>
          <td data-label="Status">${statusBadge(r.status, r.fejl_besked, r.fejl_kode)}</td>
          <td data-label="Oprettet">${relTid(r.oprettet)}</td>
          <td class="act">
            ${r.status === 'on-hold' ? `<button class="btn btn-primary btn-sm" onclick="frigiv(${r.id})">▶ Frigiv</button>` : ''}
            ${r.status === 'fejl' ? `<button class="btn btn-secondary btn-sm" onclick="gentagBatch(${r.id}, '${esc(r.fejl_kode || '')}')">↻ Gentag</button>` : ''}
            ${r.status === 'pending' || r.status === 'on-hold' ? `<button class="btn btn-danger btn-sm" onclick="annuller(${r.id})">Annuller</button>` : ''}
          </td></tr>`).join('');
    koeOpdateret();
  } catch (e) { tbody.innerHTML = `<tr><td colspan="10" class="tomt">Kunne ikke hente køen — <a href="#" onclick="hentBatches();return false;">prøv igen</a></td></tr>`; }
}

async function frigiv(id) {
  const res = await api(`/api/batches/${id}/frigiv`, 'POST');
  toast(res.ok ? 'Plade frigivet til maskinen' : (res.fejl || 'Kunne ikke frigive'), res.ok ? 'ok' : 'advarsel');
  hentBatches();
}
async function annuller(id) {
  if (!confirm('Annuller dette job?')) return;
  const res = await api(`/api/batches/${id}/annuller`, 'POST');
  if (!res.ok) toast(res.fejl || 'Kunne ikke annullere', 'advarsel');
  hentBatches();
}
async function annullerSkilt(id) {
  if (!confirm('Annuller dette skilt?')) return;
  const res = await api(`/api/skilte/${id}/annuller`, 'POST');
  if (!res.ok) toast(res.fejl || 'Kunne ikke annullere', 'advarsel');
  hentSkilteKoe();
}
async function annullerAlle() {
  if (!confirm('Annuller ALLE ventende og on-hold nøgle-jobs?')) return;
  const res = await api('/api/jobkoe/annuller-alle', 'POST');
  if (res.ok) { toast(`${res.annulleret} jobs annulleret`, 'ok'); hentBatches(); }
}

const GENTAG_ADVARSEL = 'Send programmet til maskinen igen?\n\nHar maskinen allerede nået at gravere noget af dette job, bliver det graveret to gange. Tjek emnerne først.';
// Fejlede jobbet fordi maskinen ikke kunne nås, er intet sendt → ingen risiko for dobbelt gravering, så ingen advarsel.
async function gentagBatch(id, kode) {
  if (kode !== 'forbindelse' && !confirm(GENTAG_ADVARSEL)) return;
  const r = await api(`/api/batches/${id}/gentag`, 'POST');
  toast(r.ok ? 'Sat tilbage i køen' : 'Kunne ikke gentage jobbet', r.ok ? 'ok' : 'fejl');
  hentBatches();
}
async function gentagSkilt(id, kode) {
  if (kode !== 'forbindelse' && !confirm(GENTAG_ADVARSEL)) return;
  const r = await api(`/api/skilte/${id}/gentag`, 'POST');
  toast(r.ok ? 'Sat tilbage i køen' : 'Kunne ikke gentage skiltet', r.ok ? 'ok' : 'fejl');
  hentSkilteKoe();
}

async function rydOpJobkoe(type) {
  if (!confirm('Fjern alle sendte og fejlede jobs fra listen?\n\nDe gemmes stadig og tæller med under System → Statistik.')) return;
  const res = await api('/api/jobkoe/ryd-op', 'POST', { type });
  if (res.ok) {
    toast(`${res.slettet} jobs fjernet`, 'ok');
    if (type === 'noegler') hentBatches(); else hentSkilteKoe();
  }
}

// ─── Nøgle-Templates ──────────────────────────────────────────────────────────
async function hentTemplates() {
  const rows = await api('/api/templates');
  templates = rows; // opdater state så redigerTemplate kan finde dem
  document.getElementById('template-tabel').innerHTML = rows.length === 0
    ? `<tr><td colspan="7" class="tomt">Ingen nøgle-templates endnu.</td></tr>`
    : rows.map(r => {
    let slots = 0;
    try { const g = JSON.parse(r.grid_json); slots = g.slots ? g.slots.length : 0; } catch (e) {}
    return `<tr>
      <td class="m-skjul" data-label="ID">#${r.id}</td>
      <td data-label="Navn"><span class="clickable" onclick="redigerTemplate(${r.id})">${esc(r.navn)}</span>${r.kun_block ? ' <span class="badge badge-pending" title="Templaten har valgt en anden skrifttype, men graverer i Block som i v6.1. Kan ændres under Rediger.">Block som v6.1</span>' : ''}</td>
      <td data-label="Nøgletype">${esc(r.noejle_type)}</td>
      <td data-label="Zone">${r.zone_bredde_mm}×${r.zone_hoejde_mm} mm</td>
      <td data-label="Materiale">${esc((materialer.find((m) => m.id === r.materiale_id) || {}).navn || (r.materiale_id ? '?' : 'Egne værdier'))}</td>
      <td data-label="Slots">${slots} slots</td>
      <td class="act">
        <button class="btn btn-secondary btn-sm" onclick="redigerTemplate(${r.id})">Rediger</button>
        <button class="btn btn-ghost btn-sm" onclick="kopierTemplate(${r.id})">Kopi</button>
        <button class="btn btn-danger btn-sm" onclick="sletTemplate(${r.id})">Slet</button>
      </td>
    </tr>`;
  }).join('');
}

function visNyTemplate() {
  redigerTemplateId = null;
  document.getElementById('template-form-titel').textContent = 'Ny template';
  document.getElementById('t-id').value = '';
  document.getElementById('t-navn').value = '';
  document.getElementById('t-type').value = '';
  document.getElementById('t-beskrivelse').value = '';
  document.getElementById('t-bredde').value = '18';
  document.getElementById('t-hoejde').value = '8';
  document.getElementById('t-th').value = '3.5';
  document.getElementById('t-fxy').value = '12';
  document.getElementById('t-fz').value = '40';
  document.getElementById('t-rpm').value = '16000';
  document.getElementById('t-zop').value = '5';
  document.getElementById('t-prox').value = '1.5';
  document.getElementById('t-dansk').checked = true;           // nye templates: ægte ÆØÅ
  $('t-kunblock').checked = false; $('t-kunblock-boks').style.display = 'none';
  $('t-zinde').value = ''; $('t-fraeser').value = '';
  saetMateriale(materialer.length ? materialer[0].id : null);   // nye templates: første materiale
  ['t-mark-afst', 't-sys-afst', 't-loebe-afst', 't-ekstra-afst'].forEach((id) => { $(id).value = '0'; });
  
  document.getElementById('t-maskine').value = '';
  document.getElementById('t-mark-aktiv').checked = true;
  document.getElementById('t-mark-navn').value = 'Markering';
  document.getElementById('t-mark-x').value = '0';
  document.getElementById('t-mark-y').value = '0';
  document.getElementById('t-mark-jus').value = 'venstre';
  document.getElementById('t-mark-font').value = '';
  document.getElementById('t-mark-hoejde').value = '';
  document.getElementById('t-sys-aktiv').checked = true;
  document.getElementById('t-sys-navn').value = 'System nr';
  document.getElementById('t-sys-x').value = '0';
  document.getElementById('t-sys-y').value = '5';
  document.getElementById('t-sys-jus').value = 'venstre';
  document.getElementById('t-sys-font').value = '';
  document.getElementById('t-sys-hoejde').value = '';
  document.getElementById('t-loebe-aktiv').checked = true;
  document.getElementById('t-loebe-navn').value = 'Løbenr';
  document.getElementById('t-loebe-x').value = '0';
  document.getElementById('t-loebe-y').value = '0';
  document.getElementById('t-loebe-jus').value = 'hoejre';
  document.getElementById('t-loebe-font').value = '';
  document.getElementById('t-loebe-hoejde').value = '';
  document.getElementById('t-loebe-min').value = '0';
  document.getElementById('t-loebe-prefix-aktiv').checked = false;
  document.getElementById('t-loebe-suffix-aktiv').checked = false;
  document.getElementById('t-mark-pos').value = '1';
  document.getElementById('t-sys-pos').value = '2';
  document.getElementById('t-loebe-pos').value = '3';
  document.getElementById('t-ekstra-pos').value = '4';
  document.getElementById('t-ekstra-aktiv').checked = false;
  document.getElementById('t-ekstra-navn').value = 'Ekstra';
  document.getElementById('t-ekstra-x').value = '0';
  document.getElementById('t-ekstra-y').value = '10';
  document.getElementById('t-ekstra-jus').value = 'venstre';
  document.getElementById('t-ekstra-font').value = '';
  document.getElementById('t-ekstra-hoejde').value = '';
  document.getElementById('t-grid-kol').value = '5';
  document.getElementById('t-grid-raek').value = '4';
  gridSlots = [];
  genererGrid();
  document.getElementById('template-form').style.display = 'block';
  skiftTab('t-basis');
  setTimeout(opdaterPreview, 100);
}

async function redigerTemplate(id) {
  redigerTemplateId = id;
  // Hent altid frisk data fra API
  const all = await api('/api/templates');
  templates = all;
  const tmpl = templates.find(t => t.id == id);
  if (!tmpl) return;
  
  document.getElementById('template-form-titel').textContent = 'Rediger template';
  document.getElementById('t-id').value = id;
  document.getElementById('t-navn').value = tmpl.navn;
  document.getElementById('t-type').value = tmpl.noejle_type;
  document.getElementById('t-beskrivelse').value = tmpl.beskrivelse || '';
  document.getElementById('t-bredde').value = tmpl.zone_bredde_mm;
  document.getElementById('t-hoejde').value = tmpl.zone_hoejde_mm;
  document.getElementById('t-th').value = tmpl.tekst_hoejde_mm;
  document.getElementById('t-fxy').value = tmpl.feed_xy;
  document.getElementById('t-fz').value = tmpl.feed_z;
  document.getElementById('t-rpm').value = tmpl.spindle_rpm;
  document.getElementById('t-zop').value = tmpl.z_op_mm;
  document.getElementById('t-prox').value = tmpl.prox_offset_mm || 1.5;
  document.getElementById('t-dansk').checked = !!tmpl.dansk_tegn;
  $('t-kunblock').checked = !!tmpl.kun_block; $('t-kunblock-boks').style.display = tmpl.kun_block ? 'block' : 'none';
  $('t-zinde').value = tmpl.z_loeft_inde_mm ?? ''; $('t-fraeser').value = tmpl.fraeser_bredde_mm ?? '';
  saetMateriale(tmpl.materiale_id);
  $('t-mark-afst').value = tmpl.markering_bogstav_afstand_mm || 0;
  $('t-sys-afst').value = tmpl.system_bogstav_afstand_mm || 0;
  $('t-loebe-afst').value = tmpl.loebe_bogstav_afstand_mm || 0;
  $('t-ekstra-afst').value = tmpl.ekstra_bogstav_afstand_mm || 0;
  
  document.getElementById('t-maskine').value = tmpl.maskine_id || '';
  document.getElementById('t-mark-aktiv').checked = !!tmpl.markering_aktiv;
  document.getElementById('t-mark-navn').value = tmpl.markering_navn || 'Markering';
  document.getElementById('t-mark-x').value = tmpl.markering_x || 0;
  document.getElementById('t-mark-y').value = tmpl.markering_y || 0;
  document.getElementById('t-mark-jus').value = tmpl.markering_justering || 'venstre';
  saetFontValg('t-mark-font', tmpl.markering_font);
  document.getElementById('t-mark-hoejde').value = tmpl.markering_hoejde_mm || '';
  document.getElementById('t-sys-aktiv').checked = !!tmpl.system_aktiv;
  document.getElementById('t-sys-navn').value = tmpl.system_navn || 'System nr';
  document.getElementById('t-sys-x').value = tmpl.system_x || 0;
  document.getElementById('t-sys-y').value = tmpl.system_y || 5;
  document.getElementById('t-sys-jus').value = tmpl.system_justering || 'venstre';
  saetFontValg('t-sys-font', tmpl.system_font);
  document.getElementById('t-sys-hoejde').value = tmpl.system_hoejde_mm || '';
  document.getElementById('t-loebe-aktiv').checked = !!tmpl.loebe_aktiv;
  document.getElementById('t-loebe-navn').value = tmpl.loebe_navn || 'Løbenr';
  document.getElementById('t-loebe-x').value = tmpl.loebe_x || 0;
  document.getElementById('t-loebe-y').value = tmpl.loebe_y || 0;
  document.getElementById('t-loebe-jus').value = tmpl.loebe_justering || 'hoejre';
  saetFontValg('t-loebe-font', tmpl.loebe_font);
  document.getElementById('t-loebe-hoejde').value = tmpl.loebe_hoejde_mm || '';
  document.getElementById('t-loebe-min').value = tmpl.loebe_min_laengde || 0;
  document.getElementById('t-loebe-prefix-aktiv').checked = !!tmpl.loebe_prefix_aktiv;
  document.getElementById('t-loebe-suffix-aktiv').checked = !!tmpl.loebe_suffix_aktiv;
  document.getElementById('t-mark-pos').value = tmpl.markering_position || 1;
  document.getElementById('t-sys-pos').value = tmpl.system_position || 2;
  document.getElementById('t-loebe-pos').value = tmpl.loebe_position || 3;
  document.getElementById('t-ekstra-pos').value = tmpl.ekstra_position || 4;
  document.getElementById('t-ekstra-aktiv').checked = !!tmpl.ekstra_aktiv;
  document.getElementById('t-ekstra-navn').value = tmpl.ekstra_navn || 'Ekstra';
  document.getElementById('t-ekstra-x').value = tmpl.ekstra_x ?? 0;
  document.getElementById('t-ekstra-y').value = tmpl.ekstra_y ?? 10;
  document.getElementById('t-ekstra-jus').value = tmpl.ekstra_justering || 'venstre';
  saetFontValg('t-ekstra-font', tmpl.ekstra_font);
  document.getElementById('t-ekstra-hoejde').value = tmpl.ekstra_hoejde_mm || '';
  
  const grid = JSON.parse(tmpl.grid_json);
  document.getElementById('t-grid-kol').value = grid.kolonner || 5;
  document.getElementById('t-grid-raek').value = grid.raekker || 4;
  gridSlots = grid.slots || [];
  tegnGrid();
  
  document.getElementById('template-form').style.display = 'block';
  skiftTab('t-basis');
  setTimeout(opdaterPreview, 100);
}

function skjulTemplateForm() {
  document.getElementById('template-form').style.display = 'none';
  redigerTemplateId = null;
}

function genererGrid() {
  const kol = +document.getElementById('t-grid-kol').value;
  const raek = +document.getElementById('t-grid-raek').value;
  gridSlots = [];
  for (let r = 0; r < raek; r++) {
    for (let c = 0; c < kol; c++) {
      gridSlots.push({ nr: gridSlots.length + 1, x: c * 50 + 24, y: r * 66 + 11 });
    }
  }
  tegnGrid();
}

function autoUdfyldGrid() {
  const kol    = +document.getElementById('t-grid-kol').value;
  const raek   = +document.getElementById('t-grid-raek').value;
  const startX = +document.getElementById('t-auto-startx').value;
  const startY = +document.getElementById('t-auto-starty').value;
  const dx     = +document.getElementById('t-auto-dx').value;
  const dy     = +document.getElementById('t-auto-dy').value;

  gridSlots = [];
  for (let r = 0; r < raek; r++) {
    for (let c = 0; c < kol; c++) {
      gridSlots.push({
        nr: gridSlots.length + 1,
        x: Math.round((startX + c * dx) * 10) / 10,
        y: Math.round((startY + r * dy) * 10) / 10,
      });
    }
  }
  tegnGrid();
}

function tegnGrid() {
  const tbody = document.getElementById('grid-tabel');
  tbody.innerHTML = gridSlots.map((s, i) => `
    <tr>
      <td>${esc(s.nr)}</td>
      <td><input type="number" value="${esc(s.x)}" step="0.1" style="width:80px;padding:4px;" onchange="gridSlots[${i}].x = +this.value"></td>
      <td><input type="number" value="${esc(s.y)}" step="0.1" style="width:80px;padding:4px;" onchange="gridSlots[${i}].y = +this.value"></td>
    </tr>
  `).join('');
}

// Formularens værdier i API'ets format (bruges af både gem og forhåndsvisning).
function templateFormData() {
  const v = (id, def) => { const el = $(id); return el ? el.value : def; };
  const n = (id, def) => { const el = $(id); return el ? +el.value : def; };   // som før: tomt felt = 0
  const chk = (id, def) => { const el = $(id); return el ? (el.checked ? 1 : 0) : def; };
  return {
    navn: v('t-navn', ''),
    noejle_type: v('t-type', ''),
    beskrivelse: v('t-beskrivelse', ''),
    zone_bredde_mm: n('t-bredde', 18),
    zone_hoejde_mm: n('t-hoejde', 8),
    tekst_hoejde_mm: n('t-th', 3.5),
    linje_afstand: 1.5,
    feed_xy: n('t-fxy', 12),
    feed_z: n('t-fz', 40),
    spindle_rpm: n('t-rpm', 16000),
    z_op_mm: n('t-zop', 5),
    prox_offset_mm: n('t-prox', 1.5),
    font: 'block',
    dansk_tegn: chk('t-dansk', 1),
    kun_block: chk('t-kunblock', 0),
    materiale_id: v('t-materiale', '') || null,
    z_loeft_inde_mm: talEllerTom('t-zinde'),
    fraeser_bredde_mm: talEllerTom('t-fraeser'),
    maskine_id: v('t-maskine', '') || null,
    markering_aktiv: chk('t-mark-aktiv', 1),
    markering_navn: v('t-mark-navn', 'Markering'),
    markering_x: n('t-mark-x', 0),
    markering_y: n('t-mark-y', 0),
    markering_justering: v('t-mark-jus', 'venstre'),
    markering_font: v('t-mark-font', '') || null,
    markering_hoejde_mm: n('t-mark-hoejde', 0) || 0,
    markering_bogstav_afstand_mm: n('t-mark-afst', 0) || 0,
    system_aktiv: chk('t-sys-aktiv', 1),
    system_navn: v('t-sys-navn', 'System nr'),
    system_x: n('t-sys-x', 0),
    system_y: n('t-sys-y', 5),
    system_justering: v('t-sys-jus', 'venstre'),
    system_font: v('t-sys-font', '') || null,
    system_hoejde_mm: n('t-sys-hoejde', 0) || 0,
    system_bogstav_afstand_mm: n('t-sys-afst', 0) || 0,
    loebe_aktiv: chk('t-loebe-aktiv', 1),
    loebe_navn: v('t-loebe-navn', 'Løbenr'),
    loebe_x: n('t-loebe-x', 0),
    loebe_y: n('t-loebe-y', 0),
    loebe_justering: v('t-loebe-jus', 'hoejre'),
    loebe_font: v('t-loebe-font', '') || null,
    loebe_hoejde_mm: n('t-loebe-hoejde', 0) || 0,
    loebe_bogstav_afstand_mm: n('t-loebe-afst', 0) || 0,
    loebe_min_laengde: n('t-loebe-min', 0),
    loebe_prefix_aktiv: chk('t-loebe-prefix-aktiv', 0),
    loebe_suffix_aktiv: chk('t-loebe-suffix-aktiv', 0),
    markering_position: n('t-mark-pos', 1) || 1,
    system_position: n('t-sys-pos', 2) || 2,
    loebe_position: n('t-loebe-pos', 3) || 3,
    ekstra_position: n('t-ekstra-pos', 4) || 4,
    ekstra_aktiv: chk('t-ekstra-aktiv', 0),
    ekstra_navn: v('t-ekstra-navn', 'Ekstra'),
    ekstra_x: n('t-ekstra-x', 0),
    ekstra_y: n('t-ekstra-y', 10),
    ekstra_justering: v('t-ekstra-jus', 'venstre'),
    ekstra_font: v('t-ekstra-font', '') || null,
    ekstra_hoejde_mm: n('t-ekstra-hoejde', 0) || 0,
    ekstra_bogstav_afstand_mm: n('t-ekstra-afst', 0) || 0,
    grid: { kolonner: n('t-grid-kol', 0), raekker: n('t-grid-raek', 0), slots: gridSlots },
  };
}

async function gemTemplate() {
  try {
    const data = templateFormData();
    
    let res;
    if (redigerTemplateId) {
      res = await api(`/api/templates/${redigerTemplateId}`, 'PUT', data);
    } else {
      res = await api('/api/templates', 'POST', data);
    }
    
    if (res.ok) { 
      toast('Template gemt', 'ok');
      await initDropdowns();
      hentTemplates();
      skjulTemplateForm();
    } else {
      toast('Kunne ikke gemme: ' + (res.fejl || 'ukendt fejl'), 'fejl');
    }
  } catch(e) {
    toast('Fejl ved gem af template: ' + e.message, 'fejl');
  }
}

async function sletTemplate(id) {
  if (!confirm('Slet denne template? Hvis den er i brug bliver den kun deaktiveret.')) return;
  const res = await api(`/api/templates/${id}`, 'DELETE');
  if (res.ok) {
    await initDropdowns();
    hentTemplates();
  }
}

async function kopierTemplate(id) {
  const all = await api('/api/templates');
  templates = all;
  const tmpl = templates.find(t => t.id == id);
  if (!tmpl) return;

  // Load som ny template med "Kopi af" prefix
  redigerTemplateId = null;
  document.getElementById('template-form-titel').textContent = 'Ny template (kopi)';
  document.getElementById('t-navn').value = 'Kopi af ' + tmpl.navn;
  document.getElementById('t-type').value = tmpl.noejle_type;
  document.getElementById('t-beskrivelse').value = tmpl.beskrivelse || '';
  document.getElementById('t-bredde').value = tmpl.zone_bredde_mm;
  document.getElementById('t-hoejde').value = tmpl.zone_hoejde_mm;
  document.getElementById('t-th').value = tmpl.tekst_hoejde_mm;
  document.getElementById('t-fxy').value = tmpl.feed_xy;
  document.getElementById('t-fz').value = tmpl.feed_z;
  document.getElementById('t-rpm').value = tmpl.spindle_rpm;
  document.getElementById('t-zop').value = tmpl.z_op_mm;
  document.getElementById('t-prox').value = tmpl.prox_offset_mm || 1.5;
  document.getElementById('t-dansk').checked = !!tmpl.dansk_tegn;
  $('t-kunblock').checked = !!tmpl.kun_block; $('t-kunblock-boks').style.display = tmpl.kun_block ? 'block' : 'none';
  $('t-zinde').value = tmpl.z_loeft_inde_mm ?? ''; $('t-fraeser').value = tmpl.fraeser_bredde_mm ?? '';
  saetMateriale(tmpl.materiale_id);
  $('t-mark-afst').value = tmpl.markering_bogstav_afstand_mm || 0;
  $('t-sys-afst').value = tmpl.system_bogstav_afstand_mm || 0;
  $('t-loebe-afst').value = tmpl.loebe_bogstav_afstand_mm || 0;
  $('t-ekstra-afst').value = tmpl.ekstra_bogstav_afstand_mm || 0;
  document.getElementById('t-maskine').value = tmpl.maskine_id || '';
  document.getElementById('t-mark-aktiv').checked = !!tmpl.markering_aktiv;
  document.getElementById('t-mark-navn').value = tmpl.markering_navn || 'Markering';
  document.getElementById('t-mark-x').value = tmpl.markering_x || 0;
  document.getElementById('t-mark-y').value = tmpl.markering_y || 0;
  document.getElementById('t-mark-jus').value = tmpl.markering_justering || 'venstre';
  saetFontValg('t-mark-font', tmpl.markering_font);
  document.getElementById('t-mark-hoejde').value = tmpl.markering_hoejde_mm || '';
  document.getElementById('t-sys-aktiv').checked = !!tmpl.system_aktiv;
  document.getElementById('t-sys-navn').value = tmpl.system_navn || 'System nr';
  document.getElementById('t-sys-x').value = tmpl.system_x || 0;
  document.getElementById('t-sys-y').value = tmpl.system_y || 5;
  document.getElementById('t-sys-jus').value = tmpl.system_justering || 'venstre';
  saetFontValg('t-sys-font', tmpl.system_font);
  document.getElementById('t-sys-hoejde').value = tmpl.system_hoejde_mm || '';
  document.getElementById('t-loebe-aktiv').checked = !!tmpl.loebe_aktiv;
  document.getElementById('t-loebe-navn').value = tmpl.loebe_navn || 'Løbenr';
  document.getElementById('t-loebe-x').value = tmpl.loebe_x || 0;
  document.getElementById('t-loebe-y').value = tmpl.loebe_y || 0;
  document.getElementById('t-loebe-jus').value = tmpl.loebe_justering || 'hoejre';
  saetFontValg('t-loebe-font', tmpl.loebe_font);
  document.getElementById('t-loebe-hoejde').value = tmpl.loebe_hoejde_mm || '';
  document.getElementById('t-loebe-min').value = tmpl.loebe_min_laengde || 0;
  document.getElementById('t-loebe-prefix-aktiv').checked = !!tmpl.loebe_prefix_aktiv;
  document.getElementById('t-loebe-suffix-aktiv').checked = !!tmpl.loebe_suffix_aktiv;
  document.getElementById('t-mark-pos').value = tmpl.markering_position || 1;
  document.getElementById('t-sys-pos').value = tmpl.system_position || 2;
  document.getElementById('t-loebe-pos').value = tmpl.loebe_position || 3;
  document.getElementById('t-ekstra-pos').value = tmpl.ekstra_position || 4;
  document.getElementById('t-ekstra-aktiv').checked = !!tmpl.ekstra_aktiv;
  document.getElementById('t-ekstra-navn').value = tmpl.ekstra_navn || 'Ekstra';
  document.getElementById('t-ekstra-x').value = tmpl.ekstra_x ?? 0;
  document.getElementById('t-ekstra-y').value = tmpl.ekstra_y ?? 10;
  document.getElementById('t-ekstra-jus').value = tmpl.ekstra_justering || 'venstre';
  saetFontValg('t-ekstra-font', tmpl.ekstra_font);
  document.getElementById('t-ekstra-hoejde').value = tmpl.ekstra_hoejde_mm || '';

  const grid = JSON.parse(tmpl.grid_json);
  document.getElementById('t-grid-kol').value = grid.kolonner || 5;
  document.getElementById('t-grid-raek').value = grid.raekker || 4;
  gridSlots = grid.slots ? JSON.parse(JSON.stringify(grid.slots)) : [];
  tegnGrid();

  document.getElementById('template-form').style.display = 'block';
  skiftTab('t-basis');
  setTimeout(opdaterPreview, 100);
}

async function sletSkiltTemplate(id) {
  if (!confirm('Slet denne skilt-template?')) return;
  const res = await api(`/api/skilt-templates/${id}`, 'DELETE');
  if (res.ok) {
    await initDropdowns();
    hentSkiltTemplates();
  }
}


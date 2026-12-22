// ─── Forhåndsvisning af nøgle-template (de rigtige gravér-streger) ────────────
// Serveren lægger felterne ud med SAMME motor som graveringen (/api/templates/preview),
// så det man ser er det der graveres — inkl. skrifttype, ÆØÅ og bogstavafstand.
const FELT_FARVER = { markering: '#2f80ed', system: '#27ae60', loebe: '#e08e0b', ekstra: '#9b59b6' };
let _tPrevSeq = 0;

const opdaterPreview = debounce(async () => {
  const svg = document.getElementById('felt-preview');
  if (!svg || !$('template-form') || $('template-form').style.display === 'none') return;
  const seq = ++_tPrevSeq;
  const data = templateFormData();
  data.eksempel = {
    type_felt: ($('t-eks-mark').value || '').toUpperCase(), system_nr: ($('t-eks-sys').value || '').toUpperCase(),
    loebe_nr: $('t-eks-loebe').value || '', ekstra_tekst: ($('t-eks-ekstra').value || '').toUpperCase(),
  };
  let lay;
  try { lay = await api('/api/templates/preview', 'POST', data); } catch (e) { return; }
  if (seq !== _tPrevSeq || !lay || !lay.zone) return;

  const z = lay.zone, pad = Math.max(z.bredde, z.hoejde) * 0.12 + 1;
  let x0 = -pad, y0 = z.top - pad, x1 = z.bredde + pad, y1 = z.top + z.hoejde + pad;
  lay.felter.forEach((f) => { if (f.bbox) { x0 = Math.min(x0, f.bbox[0] - 1); y0 = Math.min(y0, f.bbox[1] - 2.2); x1 = Math.max(x1, f.bbox[2] + 1); y1 = Math.max(y1, f.bbox[3] + 1); } });
  svg.setAttribute('viewBox', `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
  const navne = { markering: $('t-mark-navn').value, system: $('t-sys-navn').value, loebe: $('t-loebe-navn').value, ekstra: $('t-ekstra-navn').value };
  const fs = Math.max(0.9, z.hoejde * 0.09);
  let h = `<rect class="zone" x="0" y="${z.top}" width="${z.bredde}" height="${z.hoejde}" rx="0.4"/>`;
  const streg = +lay.stregbredde_mm || 0;     // fræserens stregbredde i mm (0 = ukendt → tynd linje)
  lay.felter.forEach((f) => {
    const farve = FELT_FARVER[f.felt] || '#333';
    const d = f.paths.map((p) => 'M' + p.map((pt) => pt[0] + ' ' + pt[1]).join('L')).join('');
    h += streg
      ? `<path d="${d}" fill="none" stroke="${farve}" stroke-opacity=".85" stroke-width="${streg}" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<path d="${d}" fill="none" stroke="${farve}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    if (f.bbox) h += `<text x="${f.bbox[0]}" y="${f.bbox[1] - 0.5}" font-size="${fs}" fill="${farve}" font-family="system-ui,sans-serif">${esc(navne[f.felt] || f.felt)}</text>`;
  });
  svg.innerHTML = h;

  const b = $('felt-banner');
  if (lay.fejl.length) b.innerHTML = `<div class="banner fejl"><b>Passer ikke i zonen</b><ul>${lay.fejl.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  else if (lay.advarsler.length) b.innerHTML = `<div class="banner advarsel"><b>Tjek lige</b><ul>${lay.advarsler.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  else b.innerHTML = lay.felter.length ? '<div class="banner ok">✓ Alle felter passer i zonen</div>' : '';
  const st = lay.statistik || {};
  $('felt-preview-info').textContent = `Zone ${z.bredde} × ${z.hoejde} mm` +
    (lay.materiale ? ` · ${lay.materiale}` : '') +
    (streg ? ` · stregerne vist i fræserens bredde (${String(streg).replace('.', ',')} mm)` : ' · fræserens stregbredde ukendt — tynde linjer') +
    ` · pr. nøgle: ${st.loeft ?? 0} penneløft, ${Math.round(st.fraesevej_mm || 0)} mm fræsevej`;
}, 150);

// ─── Materialer (nøgler) ──────────────────────────────────────────────────────
const MAT_FORM = [['mat-navn', 'navn'], ['mat-beskrivelse', 'beskrivelse'], ['mat-fxy', 'feed_xy'], ['mat-fz', 'feed_z'],
                  ['mat-rpm', 'spindle_rpm'], ['mat-zop', 'z_op_mm'], ['mat-zinde', 'z_loeft_inde_mm'],
                  ['mat-prox', 'prox_offset_mm'], ['mat-fraeser', 'fraeser'], ['mat-bredde', 'fraeser_bredde_mm']];
const fmtMm = (v) => (v == null || v === '' ? '—' : String(v).replace('.', ',') + ' mm');

async function hentMaterialer() {
  let rows = [];
  try { rows = await api('/api/materialer'); } catch (e) { toast('Kunne ikke hente materialer', 'fejl'); return; }
  materialer = rows;
  $('materiale-tabel').innerHTML = rows.length === 0
    ? `<tr><td colspan="9" class="tomt">Ingen materialer endnu.<br><button class="btn btn-secondary btn-sm mt" onclick="visNytMateriale()">+ Opret fx Messing og Akryl/plast</button></td></tr>`
    : rows.map((m) => `<tr>
      <td data-label="Navn"><span class="clickable" onclick="redigerMateriale(${m.id})"><b>${esc(m.navn)}</b></span>${m.beskrivelse ? `<div class="small muted">${esc(m.beskrivelse)}</div>` : ''}</td>
      <td data-label="Feed XY / Z">${m.feed_xy} / ${m.feed_z} in/min</td>
      <td data-label="rpm">${m.spindle_rpm}</td>
      <td data-label="Z-løft">${fmtMm(m.z_op_mm)}</td>
      <td data-label="Mellem bogst.">${m.z_loeft_inde_mm == null ? '<span class="muted">= Z-løft</span>' : fmtMm(m.z_loeft_inde_mm)}</td>
      <td data-label="Prox">${fmtMm(m.prox_offset_mm)}</td>
      <td data-label="Fræser">${esc(m.fraeser || '—')}${m.fraeser_bredde_mm ? ` <span class="muted">(${fmtMm(m.fraeser_bredde_mm)})</span>` : ''}</td>
      <td data-label="Templates">${m.templates}</td>
      <td class="act">
        <button class="btn btn-secondary btn-sm" onclick="redigerMateriale(${m.id})">Rediger</button>
        <button class="btn btn-ghost btn-sm" onclick="kopierMateriale(${m.id})">Kopi</button>
        <button class="btn btn-danger btn-sm" onclick="sletMateriale(${m.id})" ${m.templates ? 'disabled title="Bruges af templates"' : ''}>Slet</button>
      </td></tr>`).join('');
}

function udfyldMateriale(m, titel, id) {
  $('materiale-form-titel').textContent = titel;
  $('mat-id').value = id || '';
  MAT_FORM.forEach(([el, k]) => { $(el).value = m && m[k] != null ? m[k] : ''; });
  $('materiale-form').style.display = 'block';
  $('materiale-form').scrollIntoView({ behavior: 'smooth' });
  $('mat-navn').focus();
}
function visNytMateriale() {
  // Udgangspunkt: det første materiale (typisk Messing) — man retter bare det der er anderledes.
  const forlaeg = materialer[0] ? { ...materialer[0], navn: '', beskrivelse: '' } : { z_op_mm: 5, prox_offset_mm: 1.5 };
  udfyldMateriale(forlaeg, 'Nyt materiale', null);
}
function redigerMateriale(id) {
  const m = materialer.find((x) => x.id === id);
  if (m) udfyldMateriale(m, `Rediger — ${m.navn}`, id);
}
function kopierMateriale(id) {
  const m = materialer.find((x) => x.id === id);
  if (m) udfyldMateriale({ ...m, navn: m.navn + ' (kopi)' }, 'Nyt materiale (kopi)', null);
}
async function gemMateriale() {
  const data = {};
  MAT_FORM.forEach(([el, k]) => { data[k] = $(el).value.trim(); });
  const id = $('mat-id').value;
  const res = id ? await api(`/api/materialer/${id}`, 'PUT', data) : await api('/api/materialer', 'POST', data);
  if (res.ok) {
    toast('Materiale gemt', 'ok');
    $('materiale-form').style.display = 'none';
    await initDropdowns();
    hentMaterialer();
  } else {
    toast(res.fejl || 'Kunne ikke gemme', 'fejl');
  }
}
async function sletMateriale(id) {
  const m = materialer.find((x) => x.id === id);
  if (!confirm(`Slet materialet «${m ? m.navn : id}»?`)) return;
  const res = await api(`/api/materialer/${id}`, 'DELETE');
  if (res.ok) { toast('Materiale slettet', 'ok'); await initDropdowns(); hentMaterialer(); }
  else toast(res.fejl || 'Kunne ikke slette', 'fejl');
}

// ─── Skilt-Templates ──────────────────────────────────────────────────────────
async function testMaskine() {
  const id = document.getElementById('k-id').value;
  const status = document.getElementById('k-status');
  status.textContent = '⏳ Sender test-kommando...';
  status.style.color = 'var(--text-secondary)';
  let res = await api(`/api/maskiner/${id}/test`, 'POST');
  if (res.kraever_bekraeftelse) {            // maskinen har lige fået et program og graverer formentlig stadig
    if (!confirm(res.fejl)) { status.textContent = ''; return; }
    res = await api(`/api/maskiner/${id}/test`, 'POST', { tving: true });
  }
  if (res.ok) {
    status.textContent = '✓ Maskinen kører til kalibreret position (0,0) med Z oppe';
    status.style.color = '#27ae60';
  } else {
    status.textContent = `✗ Fejl: ${res.fejl}`;
    status.style.color = 'var(--accent)';
  }
}


// ─── Maskiner ──────────────────────────────────────────────────────────────────
async function hentMaskiner() {
  const rows = await api('/api/maskiner');
  document.getElementById('maskiner-tabel').innerHTML = rows.length === 0
    ? `<tr><td colspan="13" class="tomt"><span class="stor">⚙</span>Ingen maskiner endnu.<br><button class="btn btn-secondary btn-sm mt" onclick="visNyMaskine()">+ Tilføj den første maskine</button></td></tr>`
    : rows.map(r => `<tr>
    <td data-label="ID">#${r.id}</td><td data-label="Navn"><b>${esc(r.navn)}</b></td><td data-label="Model">${esc(r.model)}</td>
    <td data-label="Protokol">${esc(r.protokol)}</td><td data-label="IP">${esc(r.ip)}</td><td data-label="Port">${r.port}</td>
    <td data-label="Forbindelse" id="ms-${r.id}"><span class="ms ukendt"><span class="dot"></span>Tjekker…</span></td>
    <td data-label="Offset X">${r.offset_x || 0} mm</td><td data-label="Offset Y">${r.offset_y || 0} mm</td><td data-label="Offset Z">${r.offset_z || 0} mm</td>
    <td data-label="Spejl Y">${r.spejl_y ? '✓' : '—'}</td>
    <td data-label="Hastighed">${esc({ fuld: 'Fuld', let: 'Let', ingen: 'Ingen' }[r.optimering] || 'Fuld')}</td>
    <td class="act">
      <button class="btn btn-secondary btn-sm" onclick="pingMaskine(${r.id})" title="Opretter og lukker en forbindelse — sender ingen data">Tjek nu</button>
      <button class="btn btn-secondary btn-sm" onclick="redigerMaskine(${r.id})">Rediger</button>
      <button class="btn btn-secondary btn-sm" onclick="redigerKalibrering(${r.id})">Kalibrér</button>
      <button class="btn btn-danger btn-sm" onclick="sletMaskine(${r.id})">Slet</button>
    </td>
  </tr>`).join('');
  hentMaskinStatus();
}

const MS_TEKST = { online: 'Online', offline: 'Svarer ikke', afviser: 'Afviser forbindelsen', ukendt: 'Ikke tjekket endnu', test: 'Testserver: sender ikke' };
async function hentMaskinStatus() {
  let liste;
  try { liste = await api('/api/maskiner/status'); } catch (e) { return; }
  liste.forEach(m => {
    const el = document.getElementById('ms-' + m.id);
    if (!el) return;
    maskinStatus[m.id] = m.status;
    let sub = '';
    if (m.status === 'test') sub = 'Kontaktes ikke herfra — programmer gemmes som filer';
    else if (m.koe && m.koe.running) sub = 'Sender nu';
    else if (m.graverer_formentlig) sub = `Program sendt for ${sekTekst(m.sendt_sek_siden)} — graverer formentlig (tjekker ikke forbindelsen imens)`;
    else if (m.status === 'online') sub = `svarede ${sekTekst(m.tjekket_sek_siden)}${m.ms != null ? ' · ' + m.ms + ' ms' : ''}`;
    else if (m.status === 'ukendt') sub = 'Første tjek kommer om lidt';
    else sub = `${esc(m.fejl || '')}${m.set_online_sek_siden != null ? ' · sidst online ' + sekTekst(m.set_online_sek_siden) : ''}`;
    if (m.koe && m.koe.pending) sub += `${sub ? ' · ' : ''}${m.koe.pending} i kø`;
    el.innerHTML = `<div class="ms-boks"><span class="ms ${esc(m.status)}"><span class="dot"></span>${esc(MS_TEKST[m.status] || m.status)}</span><span class="ms-sub">${sub}</span></div>`;
  });
  opdaterMaskineAdvarsler();
}

async function pingMaskine(id) {
  const el = document.getElementById('ms-' + id);
  if (el) el.innerHTML = '<span class="ms ukendt"><span class="dot"></span>Tjekker…</span>';
  try {
    const r = await api(`/api/maskiner/${id}/ping`, 'POST');
    if (r.status === 'online') toast(`Maskinen svarer (${r.ms} ms)`, 'ok');
    else if (r.status === 'optaget' || r.status === 'test') toast(r.besked, 'info');
    else toast(r.fejl || 'Maskinen svarer ikke', 'fejl');
  } catch (e) { toast('Kunne ikke tjekke maskinen', 'fejl'); }
  hentMaskinStatus();
}

function visNyMaskine() {
  document.getElementById('maskine-form-titel').textContent = 'Ny maskine';
  document.getElementById('m-id').value = '';
  document.getElementById('m-navn').value = '';
  document.getElementById('m-model').value = '';
  document.getElementById('m-protokol').value = 'gcode';
  document.getElementById('m-ip').value = '';
  document.getElementById('m-port').value = '22000';
  document.getElementById('m-optimering').value = 'fuld';
  document.getElementById('m-status').textContent = '';
  document.getElementById('maskine-form').style.display = 'block';
  document.getElementById('maskine-form').scrollIntoView({behavior:'smooth'});
}

async function redigerMaskine(id) {
  const rows = await api('/api/maskiner');
  const r = rows.find(m => m.id === id);
  if (!r) return;
  document.getElementById('maskine-form-titel').textContent = `Rediger — ${r.navn}`;
  document.getElementById('m-id').value = r.id;
  document.getElementById('m-navn').value = r.navn || '';
  document.getElementById('m-model').value = r.model || '';
  document.getElementById('m-protokol').value = r.protokol || 'gcode';
  document.getElementById('m-ip').value = r.ip || '';
  document.getElementById('m-port').value = r.port || '';
  document.getElementById('m-optimering').value = r.optimering || 'fuld';
  document.getElementById('m-status').textContent = '';
  document.getElementById('maskine-form').style.display = 'block';
  document.getElementById('maskine-form').scrollIntoView({behavior:'smooth'});
}

async function gemMaskine() {
  const id = document.getElementById('m-id').value;
  const data = {
    navn: document.getElementById('m-navn').value.trim(),
    model: document.getElementById('m-model').value.trim(),
    protokol: document.getElementById('m-protokol').value,
    ip: document.getElementById('m-ip').value.trim(),
    port: +document.getElementById('m-port').value,
    optimering: document.getElementById('m-optimering').value,
  };
  if (!data.navn || !data.model || !data.ip || !data.port) {
    document.getElementById('m-status').textContent = '✗ Udfyld alle felter';
    document.getElementById('m-status').style.color = 'var(--accent)';
    return;
  }
  let res;
  if (id) {
    res = await api(`/api/maskiner/${id}`, 'PUT', data);
  } else {
    res = await api('/api/maskiner', 'POST', data);
  }
  if (res.ok) {
    document.getElementById('maskine-form').style.display = 'none';
    await initDropdowns();
    hentMaskiner();
  } else {
    document.getElementById('m-status').textContent = '✗ ' + (res.fejl || 'Fejl');
    document.getElementById('m-status').style.color = 'var(--accent)';
  }
}

async function sletMaskine(id) {
  if (!confirm('Slet (deaktivér) denne maskine? Eksisterende jobs bevares.')) return;
  const res = await api(`/api/maskiner/${id}`, 'DELETE');
  if (res.ok) {
    await initDropdowns();
    hentMaskiner();
  }
}

// ─── Backup: eksport/import af templates ─────────────────────────────────────
async function eksporterTemplates() {
  const status = document.getElementById('backup-status');
  status.textContent = 'Eksporterer...';
  status.style.color = 'var(--text-secondary)';
  try {
    const data = await api('/api/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const dato = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ngrave-templates-${dato}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    status.textContent = `✓ Eksporteret: ${data.templates.length} nøgle-templates, ${data.skilt_templates.length} skilt-templates`;
    status.style.color = '#27ae60';
  } catch (e) {
    status.textContent = '✗ Eksport fejlede';
    status.style.color = 'var(--accent)';
  }
}

async function importerTemplates(input) {
  const file = input.files[0];
  if (!file) return;
  const status = document.getElementById('backup-status');
  status.textContent = 'Importerer...';
  status.style.color = 'var(--text-secondary)';
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const res = await api('/api/import', 'POST', data);
    if (res.ok) {
      status.textContent = `✓ Nøgle-templates: ${res.templates.created} nye, ${res.templates.updated} opdateret · ` +
        `Skilt-templates: ${res.skilt_templates.created} nye, ${res.skilt_templates.updated} opdateret`;
      status.style.color = '#27ae60';
      await initDropdowns();
      hentTemplates();
      hentSkiltTemplates();
    } else {
      status.textContent = '✗ Import fejlede: ' + (res.fejl || 'ukendt fejl');
      status.style.color = 'var(--accent)';
    }
  } catch (e) {
    status.textContent = '✗ Ugyldig fil: ' + e.message;
    status.style.color = 'var(--accent)';
  }
  input.value = '';
}

// System-info: kørende version + seneste auto-opdaterings-log (til at se
// hvorfor en opdatering evt. fejlede — også fra mobil, efter en reboot).
async function visSystemInfo() {
  const pre = document.getElementById('sys-log');
  const ver = document.getElementById('sys-version');
  pre.style.display = 'block';
  pre.textContent = 'Henter...';
  try {
    const info = await api('/api/systeminfo');
    if (ver) ver.textContent = (info.version ? '· ' + info.version : '') +
      (info.channel === 'beta' ? '  ⚠️ BETA-kanal' : '') +
      (info.last_check ? '  · sidst tjekket ' + info.last_check.replace('T',' ') : '');
    const adv = info.advarsel
      ? `⚠️ ${info.advarsel}\n${'─'.repeat(40)}\n`
      : '';
    pre.textContent = adv + ((info.update_log && info.update_log.length)
      ? info.update_log.join('\n')
      : '(ingen opdaterings-log endnu)');
    pre.style.borderLeft = info.advarsel ? '4px solid var(--accent)' : '';
  } catch (e) {
    pre.textContent = 'Kunne ikke hente system-info';
  }
}

async function redigerKalibrering(id) {
  const rows = await api('/api/maskiner');
  const r = rows.find(m => m.id === id);
  if (!r) return;
  document.getElementById('kalibrering-titel').textContent = `Kalibrering — ${r.navn}`;
  document.getElementById('k-id').value = r.id;
  document.getElementById('k-x').value = r.offset_x || 0;
  document.getElementById('k-y').value = r.offset_y || 0;
  document.getElementById('k-z').value = r.offset_z || 0;
  document.getElementById('k-spejl-y').checked = !!r.spejl_y;
  document.getElementById('k-markering-dx').value = r.felt_markering_dx || 0;
  document.getElementById('k-markering-dy').value = r.felt_markering_dy || 0;
  document.getElementById('k-system-dx').value    = r.felt_system_dx    || 0;
  document.getElementById('k-system-dy').value    = r.felt_system_dy    || 0;
  document.getElementById('k-loebe-dx').value     = r.felt_loebe_dx     || 0;
  document.getElementById('k-loebe-dy').value     = r.felt_loebe_dy     || 0;
  document.getElementById('k-ekstra-dx').value    = r.felt_ekstra_dx    || 0;
  document.getElementById('k-ekstra-dy').value    = r.felt_ekstra_dy    || 0;
  document.getElementById('k-status').textContent = '';
  document.getElementById('kalibrering-form').style.display = 'block';
  document.getElementById('kalibrering-form').scrollIntoView({behavior:'smooth'});
}

async function gemKalibrering() {
  const id = document.getElementById('k-id').value;
  const res = await api(`/api/maskiner/${id}/kalibrering`, 'PUT', {
    offset_x: +document.getElementById('k-x').value,
    offset_y: +document.getElementById('k-y').value,
    offset_z: +document.getElementById('k-z').value,
    spejl_y:  document.getElementById('k-spejl-y').checked,
    felt_markering_dx: +document.getElementById('k-markering-dx').value,
    felt_markering_dy: +document.getElementById('k-markering-dy').value,
    felt_system_dx:    +document.getElementById('k-system-dx').value,
    felt_system_dy:    +document.getElementById('k-system-dy').value,
    felt_loebe_dx:     +document.getElementById('k-loebe-dx').value,
    felt_loebe_dy:     +document.getElementById('k-loebe-dy').value,
    felt_ekstra_dx:    +document.getElementById('k-ekstra-dx').value,
    felt_ekstra_dy:    +document.getElementById('k-ekstra-dy').value,
  });
  if (res.ok) {
    document.getElementById('k-status').textContent = '✓ Gemt';
    document.getElementById('k-status').style.color = 'var(--accent)';
    await initDropdowns();
    hentMaskiner();
  }
}

// ─── Opdatering ───────────────────────────────────────────────────────────────
let _opdFoelger = false;
function opdBoks(html, type = '') {
  const b = $('opd-boks');
  b.hidden = !html; b.className = 'mt' + (type ? ' banner ' + type : ''); b.innerHTML = html;
}
async function tjekOpdatering() {
  const k = $('opd-tjek');
  k.disabled = true; opdBoks('<p class="muted">Kontakter GitHub …</p>');
  let r;
  try { r = await api('/api/opdatering/tjek', 'POST', {}); } catch (e) { r = { ok: false, fejl: 'Ingen forbindelse til serveren' }; }
  k.disabled = false;
  if (!r.ok) { opdBoks(esc(r.fejl || 'Kunne ikke søge efter opdateringer'), 'advarsel'); return; }
  $('sys-version').textContent = '· ' + r.version + (r.kanal === 'beta' ? '  ⚠️ BETA-kanal' : '');
  if (r.art === 'ingen') { opdBoks(`<p>✓ Du har den nyeste version (${esc(r.version)}).</p>`); return; }
  opdBoks(`<p><b>Ny version: ${esc(r.maal)}</b> <span class="muted">(du har ${esc(r.version)}${r.art === 'branch' ? ', fra udviklings-branchen ' + esc(r.branch) : ''})</span></p>` +
    (r.nyt.length ? `<ul class="small" style="margin:8px 0 12px 18px;">${r.nyt.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '') +
    '<button class="btn btn-primary" onclick="startOpdatering()">⬆ Opdater nu</button>');
}
async function startOpdatering() {
  if (!confirm('Opdater nGrave nu?\n\nDatabasen kopieres først. Jobs i køen venter og sendes bagefter. nGrave er væk et øjeblik, mens den genstarter.')) return;
  let foer, r;
  try {
    foer = (await api('/api/opdatering')).start_id;
    r = await api('/api/opdatering/start', 'POST', {});
  } catch (e) { r = { ok: false, fejl: 'Ingen forbindelse til serveren' }; }
  if (!r.ok) { opdBoks(esc(r.fejl || 'Kunne ikke starte opdateringen'), 'advarsel'); return; }
  foelgOpdatering(foer);
}
async function foelgOpdatering(foer) {
  if (_opdFoelger) return;
  _opdFoelger = true; $('opd-tjek').disabled = true;
  const faerdig = (html, type) => { _opdFoelger = false; $('opd-tjek').disabled = false; opdBoks(html, type); };
  let vaekSiden = 0;
  for (;;) {
    let s = null;
    try { s = await api('/api/opdatering'); } catch (e) { /* genstarter */ }
    if (s && s.start_id !== foer) {
      try { sessionStorage.setItem('opdateret', '1'); } catch (e) {}
      location.reload(); return;
    }
    if (s) {
      vaekSiden = 0;
      if (s.fejl) { faerdig(esc(s.fejl), 'advarsel'); return; }
      if (!s.igang) { faerdig('<p>✓ Du har allerede den nyeste version.</p>'); return; }
      opdBoks(`<p>⏳ ${esc(s.trin)}</p>`);
    } else {
      vaekSiden = vaekSiden || Date.now();
      opdBoks('<p>⏳ Genstarter …</p>');
      if (Date.now() - vaekSiden > 180000) {
        faerdig('nGrave er ikke kommet op igen efter 3 minutter. Se på serveren med <code>systemctl status ngrave</code>. Databasen er kopieret til <code>/opt/ngrave/backup/</code>.', 'advarsel'); return;
      }
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}
// Åbnes siden midt i en opdatering, vises den også her.
async function visOpdateringIgang() {
  try {
    if (sessionStorage.getItem('opdateret')) {
      sessionStorage.removeItem('opdateret'); toast('nGrave er opdateret', 'ok'); tjekOpdatering(); return;
    }
  } catch (e) {}
  if (_opdFoelger) return;
  try { const s = await api('/api/opdatering'); if (s.igang) foelgOpdatering(s.start_id); } catch (e) {}
}

// ─── Statistik ────────────────────────────────────────────────────────────────
let _statSeq = 0;
const tal = (n) => Number(n || 0).toLocaleString('da-DK');
const datoDk = (d) => (d ? d.split('-').reverse().join('-') : '');

function statPeriode(p) {
  const n = new Date(), to = (x) => String(x).padStart(2, '0');
  $('stat-fra').value = p === 'alt' ? '' : `${n.getFullYear()}-${p === 'aar' ? '01' : to(n.getMonth() + 1)}-01`;
  $('stat-til').value = '';
  $('stat-gruppe').value = p === 'maaned' ? 'dag' : 'maaned';
  hentStatistik();
}
function periodeNavn(p) {
  const d = String(p || '').split('-');
  if (d.length === 2) return new Date(+d[0], +d[1] - 1, 1).toLocaleDateString('da-DK', { month: 'long', year: 'numeric' });
  return d.length === 3 ? datoDk(p) : (p || 'ukendt dato');
}
function statTabel(id, titel, rows, navn = (x) => x) {
  $(id).innerHTML = rows.length
    ? `<table class="resp"><thead><tr><th>${titel}</th><th>Nøgler</th><th>Nøgle-jobs</th><th>Skilte</th></tr></thead><tbody>${rows.map((r) =>
        `<tr><td data-label="${titel}"><b>${esc(navn(r.navn))}</b></td><td data-label="Nøgler">${tal(r.noegler)}</td><td data-label="Nøgle-jobs">${tal(r.jobs)}</td><td data-label="Skilte">${tal(r.skilte)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Intet graveret i perioden.</p>';
}
async function hentStatistik() {
  const seq = ++_statSeq;
  const q = new URLSearchParams();
  if ($('stat-fra').value) q.set('fra', $('stat-fra').value);
  if ($('stat-til').value) q.set('til', $('stat-til').value);
  $('stat-csv').href = '/api/statistik.csv?' + q;
  q.set('gruppe', $('stat-gruppe').value);
  let r;
  try { r = await api('/api/statistik?' + q); } catch (e) { toast('Kunne ikke hente statistik', 'fejl'); return; }
  if (seq !== _statSeq) return;
  if (!r.ok) { toast(r.fejl || 'Kunne ikke hente statistik', 'fejl'); return; }
  const t = r.total, o = r.oprettet_nogensinde;
  $('stat-interval').textContent = t.foerste ? `${datoDk(t.foerste)} til ${datoDk(t.seneste)}` : '';
  $('stat-tal').innerHTML = [['nøgler graveret', t.noegler], ['nøgle-jobs (plader)', t.jobs], ['skilte graveret', t.skilte]]
    .map(([n, v]) => `<div><b>${tal(v)}</b><span>${n}</span></div>`).join('');
  $('stat-nogensinde').textContent = `Oprettet siden databasens start: ${tal(o.noegler)} nøgler i ${tal(o.jobs)} jobs og ${tal(o.skilte)} skilte. ` +
    'Det tal har også annullerede og fejlede med, og jobs der blev slettet dengang oprydning slettede dem.';
  statTabel('stat-perioder', 'Periode', r.perioder, periodeNavn);
  statTabel('stat-maskiner', 'Maskine', r.maskiner);
  statTabel('stat-templates', 'Template', r.templates);
}

// ─── Init ─────────────────────────────────────────────────────────────────────
(async () => {
  byggNav();
  maalHeader();
  try { await initDropdowns(); } catch (e) { toast('Kunne ikke hente data fra serveren', 'fejl'); }
  opdaterJobFelter();
  gaaTil(location.hash.slice(1) || 'nyt-job', { noHash: true, noScroll: true });
  opdaterStatus();
  tjekServerVersion();
})();

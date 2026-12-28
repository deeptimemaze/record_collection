'use strict';
// ---------------------------------------------------------------- sync and backup (Dropbox, encrypted)
// The same design as Lifelog's sync. Each device keeps working on its own copy, offline too. Every edit is recorded
// with its time and device, and uploaded as a small file of its own under /changes/<device>/; other devices read those
// files and keep whatever is newer, per record field or per entry. Two devices never write the same file, so Dropbox
// never has to choose between them. Two edits to the same comment keep both texts. Everything in Dropbox is compressed
// and encrypted with your passphrase; Dropbox only sees unreadable files. Crate's own Dropbox folder: Apps/Deeptimemaze-Crate.
//   /crate-key.json            salt and a check, so a device can tell if the passphrase is right (no secrets)
//   /changes/<device>/N.ccs    edits
//   /snapshots/<date>_<device>_<records>.ccs   a full copy, daily (kept 30 days, then monthly for a year)
//   /Inbox/                    drop a Discogs, concerts or Tidal CSV or a Crate backup here (not encrypted: you put it
//   /archive/                  there); imported once by whichever device sees it first, then kept here encrypted
// Runs after the main script, in the same page: it reads and updates the app's own state (recs, locs, cov...).
window.CrateSync = (() => {
  const DBX_KEY = localStorage.getItem('crate-dbx-key') || 'd2lcpd9r5wyz8tu';
  const DBX_FOLDER = 'Deeptimemaze-Crate';
  const mock = () => localStorage.getItem('crate-dbx-mock');     // a stand-in Dropbox, for testing on this computer
  const dbxApi = () => mock() || 'https://api.dropboxapi.com', dbxContent = () => mock() || 'https://content.dropboxapi.com', dbxWeb = () => mock() || 'https://www.dropbox.com';
  // what syncs: the collection, storage locations, concerts, Tidal, lookups and game scores. Everything else stays on
  // the device (undo, open tabs and panels, theme and other settings), and the Discogs token never leaves it
  const SYNCED = ['vinylRecs2', 'vinylLocs', 'vinylGigs', 'vinylTidal', 'vinylArt', 'vinylCov', 'vinylEvt', 'vinylPlace', 'vinylMbRel', 'vinylOyNone', 'vinylPhotos',
    'vinylQuiz', 'vinylWhoGame', 'vinylTimeline', 'vinylTiles', 'vinylSliceSel'];
  const SYN = new Set(SYNCED), GAMES = new Set(['vinylQuiz', 'vinylWhoGame', 'vinylTimeline', 'vinylTiles', 'vinylSliceSel']), LOWER = new Set(['bestMv', 'bestT']);
  const LIVE = {vinylArt: () => arts, vinylCov: () => cov, vinylEvt: () => evt, vinylPlace: () => plc, vinylMbRel: () => mbRel, vinylOyNone: () => oyNone, vinylPhotos: () => wtDB,
    vinylTidal: () => td, vinylQuiz: () => qzStat, vinylWhoGame: () => wtStat, vinylTimeline: () => tmStat, vinylTiles: () => tlStat, vinylSliceSel: () => slStat};
  const SEP = '\u0001';
  const SY = {on: false, muted: 0, key: null, st: null, ver: new Map(), K: new Map(), dirty: new Set(), queue: [], busy: false, status: '', err: '', log: []};

  // ---- the app's storage: sync notices every write to a synced key and records what changed
  const kvSet = KV.setItem, kvDel = KV.removeItem;
  const rawGet = k => KV.getItem(k), rawSet = (k, v) => kvSet(k, v);
  KV.setItem = (k, v) => { kvSet(k, v); touch(k); };
  KV.removeItem = k => { kvDel(k); touch(k); };
  function touch(k) {
    if (!SY.on || SY.muted || !SYN.has(k)) return;
    SY.dirty.add(k); clearTimeout(SY.dt); SY.dt = setTimeout(trackNow, 1500);
  }
  const muted = f => { SY.muted++; try { return f(); } finally { SY.muted--; } };

  // ---- a small database of its own: survives clearing the collection, so a device stays connected and can fill up again
  let sdb;
  const rq = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  function sOpen() {
    return sdb ? Promise.resolve(sdb) : new Promise((res, rej) => {
      const r = indexedDB.open('crate-sync', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('outbox', {autoIncrement: true}); d.createObjectStore('ver'); };
      r.onsuccess = () => res(sdb = r.result); r.onerror = () => rej(r.error);
    });
  }
  const sStore = (s, m = 'readonly') => sdb.transaction(s, m).objectStore(s);
  const sGet = async (s, k) => { await sOpen(); return rq(sStore(s).get(k)); };
  const sPut = async (s, v, k) => { await sOpen(); return rq(sStore(s, 'readwrite').put(v, k)); };
  const sSave = () => sPut('kv', SY.st, 'state');
  const sClear = async s => { await sOpen(); return rq(sStore(s, 'readwrite').clear()); };

  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const J = v => JSON.stringify(v ?? null);
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const devGuess = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows PC' : 'This device'; };
  const rid = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---- every synced key as entries: a record's fields (id + field), a location's or concert's fields, a lookup's
  // entries one level down. An edit is one entry's new value, so two devices changing different fields both win
  const gigId = g => g.id || [g.d, g.a, g.v].join('|');
  function dictOf(k, raw) {
    let j; try { j = JSON.parse(raw || 'null'); } catch (e) { j = null; }
    if (k === 'vinylRecs2' || k === 'vinylLocs') return Object.fromEntries((Array.isArray(j) ? j : []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
    if (k === 'vinylGigs') return Object.fromEntries((Array.isArray(j) ? j : []).filter(isObj).map(g => [gigId(g), g]));
    return isObj(j) ? j : {};
  }
  function flatTop(a, v, m) { if (isObj(v) && Object.keys(v).length) { for (const b in v) m.set(a + SEP + b, J(v[b])); } else m.set(a, J(v)); return m; }
  const flat = d => { const m = new Map(); for (const a in d) flatTop(a, d[a], m); return m; };
  const topOf = e => { const i = e.indexOf(SEP); return i < 0 ? e : e.slice(0, i); };
  // what this device last knew of a key: each entry's hash, each top entry's hash, and which entries a top has
  function rebase(k) {
    const d = dictOf(k, rawGet(k)), st = {h: new Map(), top: new Map(), ents: new Map()};
    for (const a in d) { st.top.set(a, fnv(J(d[a]))); const s = new Set(); for (const [e, j] of flatTop(a, d[a], new Map())) { st.h.set(e, fnv(j)); s.add(e); } st.ents.set(a, s); }
    SY.K.set(k, st);
  }
  const kst = k => { if (!SY.K.has(k)) rebase(k); return SY.K.get(k); };

  // ---- recording edits: compare a written key with what this device last knew
  function trackNow() {
    clearTimeout(SY.dt);
    for (const k of [...SY.dirty]) { SY.dirty.delete(k); try { diffKey(k); } catch (e) { console.warn('sync track', k, e); } }
  }
  function diffKey(k) {
    const d = dictOf(k, rawGet(k)), st = kst(k), t = Date.now(), now = new Set();
    for (const a in d) {
      now.add(a); const th = fnv(J(d[a])); if (st.top.get(a) === th) continue;
      st.top.set(a, th);
      const sub = flatTop(a, d[a], new Map()), old = st.ents.get(a) || new Set();
      for (const [e, j] of sub) { const h = fnv(j), b = st.h.get(e); if (b === h) continue; st.h.set(e, h); addChange({s: k, e, v: JSON.parse(j), t, b}); }
      for (const e of old) if (!sub.has(e)) { addChange({s: k, e, del: 1, t, b: st.h.get(e)}); st.h.delete(e); }
      st.ents.set(a, new Set(sub.keys()));
    }
    for (const a of [...st.top.keys()]) if (!now.has(a)) {
      for (const e of st.ents.get(a) || []) { addChange({s: k, e, del: 1, t, b: st.h.get(e)}); st.h.delete(e); }
      st.top.delete(a); st.ents.delete(a);
    }
  }
  const vk = c => c.s + '|' + c.e;
  function addChange(c) {
    SY.ver.set(vk(c), c.t); SY.queue.push(c);
    clearTimeout(SY.ft); SY.ft = setTimeout(() => sFlush().catch(console.warn), 400);
    clearTimeout(SY.pt); SY.pt = setTimeout(() => syncNow('edit'), 8000);
    clearTimeout(SY.ht); SY.ht = setTimeout(() => hud(), 300);       // once, not once per edit: a restore makes thousands
  }
  // waiting edits are kept in batches, one per save, and the edit times as one table: a restore of thousands stays quick
  async function sFlush() {
    clearTimeout(SY.ft); const q = SY.queue.splice(0); if (!q.length) return; await sOpen();
    await new Promise((res, rej) => { const t = sdb.transaction(['outbox', 'ver'], 'readwrite');
      t.objectStore('outbox').add(q); t.objectStore('ver').put(SY.ver, 'all');
      t.oncomplete = res; t.onerror = () => rej(t.error); });
  }
  async function outboxCount() { await sOpen(); const all = await rq(sStore('outbox').getAll()); return all.reduce((n, b) => n + (Array.isArray(b) ? b.length : 1), 0) + SY.queue.length; }

  // ---- applying entries to the app's own state, in place: an open lookup keeps working on the same records
  function applyOps(k, ops) {
    if (!ops.length) return;
    ops.sort((x, y) => (x.e.includes(SEP) ? 0 : 1) - (y.e.includes(SEP) ? 0 : 1));    // fields first, then whole entries
    const split = e => { const i = e.indexOf(SEP); return i < 0 ? [e, null] : [e.slice(0, i), e.slice(i + 1)]; };
    if (k === 'vinylRecs2' || k === 'vinylLocs' || k === 'vinylGigs') {
      const list = k === 'vinylRecs2' ? recs : k === 'vinylLocs' ? locs : gigs, idOf = k === 'vinylGigs' ? gigId : x => String(x.id);
      const idx = new Map(list.map(x => [idOf(x), x])), touched = new Set(), gone = new Set();
      for (const o of ops) {
        const [a, b] = split(o.e); let x = idx.get(a);
        if (b === null) { if (o.del && x) gone.add(x); continue; }
        if (o.del) { if (x) { delete x[b]; touched.add(x); } continue; }
        if (!x) { x = k === 'vinylGigs' ? {} : {id: a}; list.push(x); idx.set(a, x); }
        x[b] = structuredClone(o.v); touched.add(x); gone.delete(x);
      }
      for (const x of touched) if (k === 'vinylGigs' ? !Object.keys(x).length : !('id' in x)) gone.add(x);
      const keep = list.filter(x => !gone.has(x));
      if (k === 'vinylRecs2') { recs = keep; touched.forEach(x => { if (!gone.has(x)) norm(x); }); rawSet(k, JSON.stringify(recs.map(slimRec))); }
      else if (k === 'vinylLocs') { locs = keep; rawSet(k, JSON.stringify(locs)); }
      else { gigs = keep.sort((x, y) => String(y.d || '').localeCompare(String(x.d || ''))); gigIx = null; rawSet(k, JSON.stringify(gigs)); }
      return;
    }
    const o = LIVE[k](); if (!o) return;
    for (const op of ops) {
      const [a, b] = split(op.e);
      if (b !== null) {
        if (op.del) { if (isObj(o[a])) { delete o[a][b]; if (!Object.keys(o[a]).length) delete o[a]; } }
        else { if (!isObj(o[a])) o[a] = {}; o[a][b] = structuredClone(op.v); }
      } else if (op.del) { if (!(isObj(o[a]) && Object.keys(o[a]).length)) delete o[a]; }
      else if (GAMES.has(k) && typeof op.v === 'number') o[a] = LOWER.has(a) ? (o[a] && op.v ? Math.min(o[a], op.v) : o[a] || op.v) : Math.max(+o[a] || 0, op.v);
      else if (isObj(op.v) && !Object.keys(op.v).length) { if (!isObj(o[a])) o[a] = {}; }
      else o[a] = structuredClone(op.v);
    }
    rawSet(k, JSON.stringify(o));
  }

  // ---- encryption: AES-GCM with a key made from your passphrase (PBKDF2, 600,000 rounds); gzip first
  const te = new TextEncoder(), dec = new TextDecoder();
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64url = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function deriveKey(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
  }
  async function gzip(bytes, on) {
    const st = new Blob([bytes]).stream().pipeThrough(on ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  async function sealBytes(bytes, magic = 'CRS1', key = SY.key) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, await gzip(bytes, true)));
    const out = new Uint8Array(16 + ct.length); out.set(te.encode(magic)); out.set(iv, 4); out.set(ct, 16); return out;
  }
  async function unsealBytes(buf, key = SY.key) {
    const u = new Uint8Array(buf); if (!/^CR[SB]1$/.test(dec.decode(u.slice(0, 4)))) throw new Error('not a Crate sync file');
    let plain; try { plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: u.slice(4, 16)}, key, u.slice(16)); }
    catch (e) { throw new Error('a file in Dropbox was encrypted with a different passphrase. Press “Disconnect” and connect again with the passphrase you chose first'); }
    return gzip(new Uint8Array(plain), false);
  }
  const seal = (obj, key) => sealBytes(te.encode(JSON.stringify(obj)), 'CRS1', key);
  const unseal = async (buf, key) => JSON.parse(dec.decode(await unsealBytes(buf, key)));

  // ---- Dropbox
  const redirectURI = () => location.origin + location.pathname.replace(/index\.html$/, '');
  const apiArg = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  async function dbxConnect() {
    const v = b64url(crypto.getRandomValues(new Uint8Array(48))), ch = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(v))));
    // an iPhone home-screen app can't be sent back after signing in: show the code to paste instead
    const paste = navigator.standalone === true, state = b64url(crypto.getRandomValues(new Uint8Array(12)));
    await sPut('kv', {v, state, paste}, 'pkce');
    const u = `${dbxWeb()}/oauth2/authorize?client_id=${DBX_KEY}&response_type=code&code_challenge=${ch}&code_challenge_method=S256&token_access_type=offline` +
      (paste ? '' : `&state=${state}&redirect_uri=${encodeURIComponent(redirectURI())}`);
    if (paste) { window.open(u, '_blank'); return codePrompt(); }
    location.href = u;
  }
  async function dbxExchange(code, pkce) {
    if (!pkce) throw new Error('Start again with “Connect Dropbox”.');
    const r = await fetch(dbxApi() + '/oauth2/token', {method: 'POST', body: new URLSearchParams({grant_type: 'authorization_code', code, client_id: DBX_KEY, code_verifier: pkce.v, ...(pkce.paste ? {} : {redirect_uri: redirectURI()})})});
    if (!r.ok) throw new Error('Dropbox did not accept the sign-in (' + r.status + '). Try connecting again.');
    const j = await r.json();
    SY.st.auth = {refresh: j.refresh_token, access: j.access_token, exp: Date.now() + j.expires_in * 1000, account: j.account_id};
    await sSave(); await sPut('kv', null, 'pkce');
  }
  async function dbxToken() {
    const a = SY.st.auth; if (!a) throw new Error('Not connected to Dropbox');
    if (a.access && a.exp > Date.now() + 60000) return a.access;
    const r = await fetch(dbxApi() + '/oauth2/token', {method: 'POST', body: new URLSearchParams({grant_type: 'refresh_token', refresh_token: a.refresh, client_id: DBX_KEY})});
    if (r.status === 400 || r.status === 401) { SY.st.auth = null; await sSave(); SY.on = false; throw new Error('The Dropbox sign-in has ended. Connect again on Data → App → Sync.'); }
    if (!r.ok) throw new Error('Dropbox is not answering (' + r.status + ')');
    const j = await r.json(); a.access = j.access_token; a.exp = Date.now() + j.expires_in * 1000; await sSave(); return a.access;
  }
  async function dbx(path, body, opt = {}) {
    for (let tries = 0; tries < 5; tries++) {
      const tok = await dbxToken();
      const r = opt.content
        ? await fetch(dbxContent() + '/2/' + path, {method: 'POST', headers: {Authorization: 'Bearer ' + tok, 'Dropbox-API-Arg': apiArg(body), ...(opt.data ? {'Content-Type': 'application/octet-stream'} : {})}, body: opt.data})
        : await fetch(dbxApi() + '/2/' + path, {method: 'POST', headers: {Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      if (r.status === 401) {       // a missing permission: say which; an expired sign-in: renew it once
        const j = await r.json().catch(() => ({})), sum = j.error_summary || '';
        if (/missing_scope/.test(sum)) throw new Error(`Crate's Dropbox app lacks the permission “${j.error?.required_scope || 'files.content.write'}”. On dropbox.com/developers/apps → ${DBX_FOLDER} → Permissions, tick it and press Submit. Then press “Disconnect” here and connect again.`);
        if (tries) throw new Error('Dropbox did not accept Crate’s sign-in (' + (sum || 401) + '). Press “Disconnect” and connect again.');
        SY.st.auth.exp = 0; continue;
      }
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * (tries + 1)); continue; }
      if (r.status === 409) { const j = await r.json().catch(() => ({})); const e = new Error(j.error_summary || 'conflict'); e.summary = j.error_summary || ''; throw e; }
      if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(`Dropbox said ${r.status} to ${path}: ${t.slice(0, 200)}`); }
      return opt.content && !opt.data ? r : r.json();
    }
    throw new Error('Dropbox is busy. Crate will try again later.');
  }
  async function dbxList(path, recursive = false) {
    let j; try { j = await dbx('files/list_folder', {path, recursive}); } catch (e) { if (/not_found/.test(e.summary)) return []; throw e; }
    const out = [...j.entries];
    while (j.has_more) { j = await dbx('files/list_folder/continue', {cursor: j.cursor}); out.push(...j.entries); }
    return out.filter(e => e['.tag'] === 'file');
  }
  const dbxUp = (path, bytes, mode = 'overwrite') => dbx('files/upload', {path, mode, mute: true, autorename: false}, {content: true, data: bytes});
  const dbxDown = async path => (await dbx('files/download', {path}, {content: true})).arrayBuffer();
  const dbxDel = path => dbx('files/delete_v2', {path}).catch(() => {});

  // ---- dialogs, in the app's own style
  function dlg(html, wire) {
    document.getElementById('dlg')?.remove();
    const d = document.createElement('div'); d.id = 'dlg'; d.className = 'sydlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = `<div>${html}</div>`; document.body.appendChild(d);
    const close = () => d.remove(); wire(d, close); return d;
  }
  function keySetup() {
    return new Promise(async done => {
      let doc = null;
      try { doc = JSON.parse(dec.decode(await dbxDown('/crate-key.json'))); } catch (e) { if (!/not_found/.test(e.summary || '')) { SY.err = e.message; hud(); return done(false); } }
      const fresh = !doc;
      dlg(`<h2 class="dh" style="margin:0 0 12px">${fresh ? 'Choose a passphrase' : 'Enter your passphrase'}</h2>
        <p class="mute">${fresh ? 'Everything Crate stores in Dropbox is encrypted with it. You type it once on each device. <b>Write it down somewhere safe:</b> without it the copy in Dropbox can’t be opened (your devices keep their own copies).' : 'The passphrase you chose when you first connected Crate to Dropbox.'}</p>
        <label class="sylab" for="spP">Passphrase</label><input type="password" id="spP" autocomplete="new-password">${fresh ? '<label class="sylab" for="spP2">Again</label><input type="password" id="spP2" autocomplete="new-password">' : ''}
        <p id="spErr" class="syerr" role="alert"></p><button class="btn pri" id="spOk">${fresh ? 'Encrypt and continue' : 'Unlock'}</button><button class="btn" id="spNo">Cancel</button>`, (b, close) => {
        b.querySelector('#spP').focus();
        b.querySelector('#spNo').onclick = () => { close(); done(false); };
        const ok = async () => {
          const p = b.querySelector('#spP').value, err = m => b.querySelector('#spErr').textContent = m, btn = b.querySelector('#spOk');
          if (fresh && p.length < 10) return err('Use at least 10 characters: a few words work well.');
          if (fresh && p !== b.querySelector('#spP2').value) return err('The two don’t match.');
          btn.disabled = true; err('Working…');
          try {
            if (fresh) {
              const salt = crypto.getRandomValues(new Uint8Array(16)), iter = 600000, key = await deriveKey(p, salt, iter);
              const d = {v: 1, salt: b64(salt), iter, check: b64(await seal({crate: 'check'}, key))};
              await dbxUp('/crate-key.json', te.encode(JSON.stringify(d)), 'add');
              SY.key = key;
            } else {
              const key = await deriveKey(p, unb64(doc.salt), doc.iter);
              try { await unseal(unb64(doc.check), key); } catch (e) { btn.disabled = false; return err('That passphrase doesn’t open your Crate data.'); }
              SY.key = key;
            }
            await sPut('kv', SY.key, 'key'); close(); done(true);
          } catch (e) { btn.disabled = false; err(e.message); }
        };
        b.querySelector('#spOk').onclick = ok;
        b.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') ok(); });
      });
    });
  }
  function codePrompt() {
    dlg(`<h2 class="dh" style="margin:0 0 12px">Paste the code from Dropbox</h2><p class="mute">Allow Crate on the Dropbox page that opened, then copy the code it shows and paste it here.</p>
      <label class="sylab" for="scCode">Code</label><input type="text" id="scCode" autocomplete="off" autocapitalize="off" spellcheck="false"><p id="scErr" class="syerr" role="alert"></p>
      <button class="btn pri" id="scOk">Connect</button><button class="btn" id="scNo">Cancel</button>`, (b, close) => {
      b.querySelector('#scNo').onclick = close;
      b.querySelector('#scOk').onclick = async () => {
        try { await dbxExchange(b.querySelector('#scCode').value.trim(), await sGet('kv', 'pkce')); close(); await afterAuth(); }
        catch (e) { b.querySelector('#scErr').textContent = e.message; }
      };
    });
  }
  // the first time on a device that has records while Dropbox has a collection too
  function joinAsk(n, devName) {
    return new Promise(done => dlg(`<h2 class="dh" style="margin:0 0 12px">Dropbox already has a collection</h2>
      <p class="mute">Dropbox: ${n.toLocaleString('en')} records, last copy from ${esc(devName || 'another device')}.<br>This device: ${recs.length.toLocaleString('en')} records.</p>
      <div class="syopts" role="radiogroup">${[['merge', 'Merge both', 'Keep everything from both. Where both have something different, Dropbox’s copy wins. Recommended.'],
        ['dropbox', 'Use Dropbox’s', 'Replace this device’s collection with the one in Dropbox.'],
        ['device', 'Use this device’s', 'Make this device’s collection the one in Dropbox (your other devices follow).']]
        .map(([v, t, d], i) => `<button class="syopt${i ? '' : ' on'}" role="radio" aria-checked="${!i}" data-jo="${v}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
      <p class="mute" style="margin-top:8px">Either way, what this device has is first saved as a copy in Dropbox.</p>
      <button class="btn pri" id="joOk">Continue</button><button class="btn" id="joNo">Not now</button>`, (b, close) => {
      let pick = 'merge';
      b.querySelectorAll('[data-jo]').forEach(x => x.onclick = () => { pick = x.dataset.jo; b.querySelectorAll('[data-jo]').forEach(y => { y.classList.toggle('on', y === x); y.setAttribute('aria-checked', y === x); }); });
      b.querySelector('#joOk').onclick = () => { close(); done(pick); };
      b.querySelector('#joNo').onclick = () => { close(); done(null); };
    }));
  }

  // ---- start
  async function start() {
    await sOpen();
    SY.st = (await sGet('kv', 'state')) || {dev: 'd' + rid(), devName: devGuess(), seq: 0, cursors: {}};
    await sSave();
    // back from Dropbox's sign-in page
    const q = new URLSearchParams(location.search);
    if (q.get('code')) {
      const pkce = await sGet('kv', 'pkce'); history.replaceState(history.state, '', location.pathname);
      view = 'data'; dTab = 'app'; dPage = 0; render();
      if (pkce && q.get('state') === pkce.state) { try { await dbxExchange(q.get('code'), pkce); await afterAuth(); } catch (e) { toast(e.message, true); } }
      return hud();
    }
    if (!SY.st.auth) return hud();
    SY.key = await sGet('kv', 'key');
    if (!SY.key) return hud();
    await begin();
  }
  async function afterAuth() {
    hud('Connected to Dropbox');
    if (!(await keySetup())) { toast('Dropbox is connected, but sync waits for your passphrase (Data → App → Sync).'); return hud(); }
    await begin();
  }
  async function begin() {
    // what this device has now, so only real edits count as changes
    for (const k of SYNCED) rebase(k);
    await sOpen();
    SY.ver = (await sGet('ver', 'all')) || new Map();
    SY.on = true;
    if (!SY.wired) {
      SY.wired = true;
      setInterval(() => { if (!document.hidden) syncNow('timer'); }, 5 * 60000);
      document.addEventListener('visibilitychange', () => { if (document.hidden) { trackNow(); sFlush().catch(() => {}); } else syncNow('back'); });
      addEventListener('online', () => syncNow('online'));
    }
    await syncNow('start');
  }
  async function disconnect() {
    trackNow(); SY.on = false; SY.st.auth = null; SY.key = null; SY.st.joined = false; SY.st.cursors = {};
    await sSave(); await sPut('kv', null, 'key'); await sClear('outbox'); await sClear('ver'); SY.err = ''; hud();
  }
  // clearing the collection on this device while connected: it forgets what it had synced and fills up again from Dropbox
  async function forgetLocal(clear) {
    muted(clear); for (const k of SYNCED) rebase(k);
    SY.dirty.clear(); SY.queue = []; SY.st.joined = false; SY.st.cursors = {}; await sSave(); await sClear('outbox'); await sClear('ver'); SY.ver = new Map();
    setTimeout(() => syncNow('refill'), 300);
  }

  // ---- one round: others' edits in, the Inbox, our edits out, a daily copy
  async function syncNow(why) {
    if (!SY.on || !SY.key || SY.busy || !navigator.onLine) return;
    SY.busy = true; clearTimeout(SY.pt); hud('Syncing…');
    let changed = 0;
    // each step on its own: one that fails (say the Inbox) must not keep this device's edits from going out
    const errs = [], step = async (name, f) => { try { return (await f()) || 0; } catch (e) { errs.push(`${name}: ${e.message}`); console.warn('sync', name, e); return 0; } };
    try {
      trackNow(); await sFlush();
      if (!SY.st.joined) { const j = await join(); if (j === null) { SY.err = 'Sync waits until you choose how to join (Sync now).'; return; } changed += j; }
      // while a full card or a dialog is open, others' edits wait: what you're editing stays as you see it
      const calm = !sheetOpen && !document.getElementById('dlg');
      if (calm) changed += await step('getting edits from your other devices', pull);
      if (calm) changed += await step('the Inbox', inbox);
      await step('sending this device’s edits', push);
      await step('the daily copy', () => snapshot());
      if (!errs.length) SY.st.lastSync = Date.now();
      SY.err = errs.join(' · '); await sSave();
    } catch (e) { SY.err = e.message || String(e); console.warn('sync', e); }
    finally { SY.busy = false; hud(); }
    if (changed && !sheetOpen) { if (view === 'data') dataView(); else render(); }
  }

  // first time on this device: start Dropbox from it, or fill it from Dropbox, or both
  async function join() {
    const snaps = await snapList();
    if (!snaps.length) { SY.st.joined = true; await sSave(); await snapshot(true); return 0; }
    const s0 = snaps[0], snap = await unseal(await dbxDown(s0.path));
    let mode = 'dropbox';
    if (recs.length) {
      mode = await joinAsk(s0.n, snap.devName); if (!mode) return null;
      hud('Saving this device’s copy…');
      await dbxUp(`/snapshots/before-join_${SY.st.dev}_${recs.length}_${today()}.ccs`, await seal(snapData()), 'overwrite');   // what this device had, just in case
    }
    hud('Joining…'); const own = adopt(snap.data || {}, mode);
    SY.st.cursors = {...snap.cursors}; delete SY.st.cursors[SY.st.dev]; SY.st.joined = true; await sSave();
    if (mode === 'device') { await push(); await snapshot(true); }
    if (own.length) {
      // what only this device had: put back after the other devices' later edits, and sent to them
      // (unless the record, location or concert it belongs to was deleted in the meantime)
      await pull(); const t = Date.now(), by = new Map();
      for (const o of own) { const d = by.get(o.s) || (by.set(o.s, []), by.get(o.s)); d.push(o); }
      for (const [k, l] of by) {
        const list = k === 'vinylRecs2' || k === 'vinylLocs' || k === 'vinylGigs', tops = list ? new Set(Object.keys(dictOf(k, rawGet(k)))) : null;
        const ok = l.filter(o => !list || tops.has(topOf(o.e)));
        applyOps(k, ok.map(o => ({e: o.e, v: o.v}))); rebase(k); ok.forEach(o => addChange({...o, t}));
      }
    }
    return 1;
  }
  // take a full copy's data: merge (Dropbox wins where both differ, what only this device has goes out), dropbox (become
  // Dropbox's copy), device (Dropbox becomes this device's copy), restore (become the copy, and the other devices follow)
  function adopt(data, mode) {
    trackNow(); const t = Date.now(), own = [];
    for (const k of SYNCED) {
      if (data[k] === undefined && mode !== 'device') continue;
      const remote = flat(dictOf(k, data[k])), local = flat(dictOf(k, rawGet(k)));
      if (mode === 'device') {
        for (const [e, j] of local) if (remote.get(e) !== j) addChange({s: k, e, v: JSON.parse(j), t});
        for (const e of remote.keys()) if (!local.has(e)) addChange({s: k, e, del: 1, t});
        continue;
      }
      const ops = [];
      for (const [e, j] of remote) if (local.get(e) !== j) ops.push({e, v: JSON.parse(j)});
      if (mode !== 'merge') for (const e of local.keys()) if (!remote.has(e)) ops.push({e, del: 1});
      applyOps(k, ops); rebase(k);
      if (mode === 'merge') for (const [e, j] of local) if (!remote.has(e)) own.push({s: k, e, v: JSON.parse(j)});
      if (mode === 'restore') for (const o of ops) addChange({s: k, e: o.e, ...(o.del ? {del: 1} : {v: o.v}), t});
    }
    return own;
  }
  const snapData = () => ({at: Date.now(), app: APP_VERSION, dev: SY.st.dev, devName: SY.st.devName, cursors: {...SY.st.cursors, [SY.st.dev]: SY.st.seq},
    records: recs.length, data: Object.fromEntries(SYNCED.map(k => [k, rawGet(k)]).filter(([, v]) => v != null))});

  async function pull() {
    const mine = SY.st.dev;
    const files = (await dbxList('/changes', true)).map(f => { const m = f.path_lower.match(/^\/changes\/([^/]+)\/(\d+)\.ccs$/); return m && {dev: m[1], seq: +m[2], path: f.path_lower}; })
      .filter(f => f && f.dev !== mine && f.seq > (SY.st.cursors[f.dev] || 0)).sort((a, b) => a.dev < b.dev ? -1 : a.dev > b.dev ? 1 : a.seq - b.seq);
    let n = 0;
    for (const f of files) {
      hud('Getting edits…');
      const b = await unseal(await dbxDown(f.path));
      n += await applyBatch(b);
      SY.st.cursors[f.dev] = f.seq; (SY.st.seen ||= {})[f.dev] = {name: b.devName, at: b.at}; await sSave();
    }
    return n;
  }
  async function applyBatch(b) {
    trackNow();
    const byKey = new Map(), merged = [], seen = [];
    for (const c of b.changes) {
      if (!SYN.has(c.s)) continue;
      const key = vk(c), mine = SY.ver.get(key) || 0, newer = c.t > mine || (c.t === mine && b.dev > SY.st.dev), lh = kst(c.s).h.get(c.e);
      seen.push(key);
      if (!c.del && lh !== undefined && lh === fnv(J(c.v))) { SY.ver.set(key, Math.max(mine, c.t)); continue; }     // already the same
      const ops = byKey.get(c.s) || (byKey.set(c.s, []), byKey.get(c.s));
      if (GAMES.has(c.s)) { ops.push({e: c.e, v: c.v, del: c.del}); continue; }                           // best scores: the better one
      // the same comment edited on two devices: keep both, oldest first (both devices end up with the same text)
      if (c.s === 'vinylRecs2' && c.e.endsWith(SEP + 'comment') && !c.del && typeof c.v === 'string' && lh !== undefined && lh !== c.b && mine > 0) {     // no base: the comment was empty there
        const r = recs.find(x => String(x.id) === topOf(c.e)), loc = r && r.comment;
        if (loc && c.v && !c.v.includes(loc) && !loc.includes(c.v)) {
          const [o, nw] = newer ? [[loc, SY.st.devName], [c.v, b.devName]] : [[c.v, b.devName], [loc, SY.st.devName]];
          const text = `${o[0]}\n\n— also written on ${nw[1]} —\n${nw[0]}`;
          ops.push({e: c.e, v: text}); merged.push({s: c.s, e: c.e, v: text}); continue;
        }
      }
      if (!newer) continue;
      ops.push({e: c.e, v: c.v, del: c.del}); SY.ver.set(key, c.t);
    }
    let n = 0;
    for (const [k, ops] of byKey) { if (!ops.length) continue; applyOps(k, ops); rebase(k); n += ops.length; }
    const t = Date.now(); for (const m of merged) addChange({...m, t});          // recorded as a new edit, so the other device gets the joined text too
    if (seen.length) await sPut('ver', SY.ver, 'all').catch(() => {});
    return n;
  }
  async function push() {
    trackNow(); await sFlush(); await sOpen();
    const rows = await new Promise((res, rej) => { const out = []; const r = sStore('outbox').openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return res(out); out.push([c.key, c.value]); c.continue(); }; r.onerror = () => rej(r.error); });
    if (!rows.length) return 0;
    hud('Sending edits…');
    const last = new Map(); for (const c of rows.flatMap(([, b]) => Array.isArray(b) ? b : [b])) { const p = last.get(vk(c)); last.set(vk(c), p && p.b !== undefined ? {...c, b: p.b} : c); }    // the latest of each, based on what was there first
    const changes = [...last.values()];
    let seq = (SY.st.seq || 0) + 1;
    const send = () => seal({dev: SY.st.dev, devName: SY.st.devName, seq, at: Date.now(), app: APP_VERSION, changes}).then(b => dbxUp(`/changes/${SY.st.dev}/${String(seq).padStart(8, '0')}.ccs`, b, 'add'));
    try { await send(); }
    catch (e) {
      // the number is taken: this device stopped once between sending and noting it. Go on after the last one it sent
      if (!/conflict/.test(e.summary || e.message)) throw e;
      const nums = (await dbxList('/changes/' + SY.st.dev)).map(f => +(f.name.match(/^(\d+)\.ccs$/)?.[1] || 0));
      seq = Math.max(seq, ...nums) + 1; await send();
    }
    SY.st.seq = seq; await sSave();
    await new Promise((res, rej) => { const t = sdb.transaction('outbox', 'readwrite'); for (const [k] of rows) t.objectStore('outbox').delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); });
    return changes.length;
  }
  // full copies: <date>_<device>_<records>.ccs
  async function snapList() {
    return (await dbxList('/snapshots')).map(f => { const m = f.name.match(/^(\d{4}-\d\d-\d\d)_([^_]+)_(\d+)\.ccs$/); return m && {name: f.name, path: f.path_lower, day: m[1], dev: m[2], n: +m[3]}; })
      .filter(Boolean).sort((a, b) => a.name < b.name ? 1 : -1);
  }
  // a full copy once a day: 30 daily copies, then one a month for a year
  async function snapshot(force) {
    const snaps = await snapList(); SY.st.snapN = snaps.length;
    if (!force && snaps[0] && snaps[0].day === today()) { SY.st.snapAt = snaps[0].day; return; }
    await push();
    hud('Saving the daily copy…');
    const name = `${today()}_${SY.st.dev}_${recs.length}.ccs`;
    await dbxUp('/snapshots/' + name, await seal(snapData()));
    const keep = new Set(), months = new Set(), all = [{name, day: today()}, ...snaps.filter(s => s.name !== name)];
    all.forEach((f, i) => { const m = f.day.slice(0, 7); if (i < 30) keep.add(f.name); else if (!months.has(m) && months.size < 12) { months.add(m); keep.add(f.name); } });
    for (const f of snaps) if (!keep.has(f.name)) await dbxDel(f.path);
    SY.st.snapN = keep.size; SY.st.snapAt = today(); await sSave();
  }
  async function restore() {
    if (SY.busy) return toast('Crate is syncing. Try again in a moment.');
    let snaps; try { hud('Looking for copies…'); snaps = await snapList(); } catch (e) { hud(); return toast(e.message, true); } hud();
    if (!snaps.length) return toast('There are no daily copies in Dropbox yet.');
    const names = {[SY.st.dev]: SY.st.devName}; for (const [d, o] of Object.entries(SY.st.seen || {})) names[d] = o.name;
    const fmt = s => { const d = new Date(s.day + 'T12:00'); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
    dlg(`<h2 class="dh" style="margin:0 0 12px">Restore a daily copy</h2><p class="mute">Pick a copy. Your collection becomes what it was then, on all your devices. Undo (Data → Collection) can take the records back on this device.</p>
      <div class="sysnaps" role="radiogroup">${snaps.map((s, i) => `<button class="sysnap${i ? '' : ' on'}" role="radio" aria-checked="${!i}" data-sn="${i}"><span>${fmt(s)} · ${esc(names[s.dev] || 'another device')}</span><b>${s.n.toLocaleString('en')}</b></button>`).join('')}</div>
      <p id="rsErr" class="syerr" role="alert"></p><button class="btn pri" id="rsOk">Restore ${fmt(snaps[0])}</button><button class="btn" id="rsNo">Cancel</button>`, (b, close) => {
      let pick = 0;
      b.querySelectorAll('[data-sn]').forEach(x => x.onclick = () => { pick = +x.dataset.sn; b.querySelectorAll('[data-sn]').forEach(y => { y.classList.toggle('on', y === x); y.setAttribute('aria-checked', y === x); }); b.querySelector('#rsOk').textContent = 'Restore ' + fmt(snaps[pick]); });
      b.querySelector('#rsNo').onclick = close;
      b.querySelector('#rsOk').onclick = async () => {
        const btn = b.querySelector('#rsOk'); btn.disabled = true; btn.textContent = 'Restoring…';
        try {
          const snap = await unseal(await dbxDown(snaps[pick].path));
          setUndo('restore', ''); adopt(snap.data || {}, 'restore');
          noteUndo(`Restored the daily copy from ${fmt(snaps[pick])}: ${recs.length} records.`);
          close(); toast(`Restored the copy from ${fmt(snaps[pick])}: ${recs.length.toLocaleString('en')} records. Your other devices follow at their next sync.`);
          if (view === 'data') dataView(); else render();
          syncNow('restore');
        } catch (e) { btn.disabled = false; btn.textContent = 'Restore ' + fmt(snaps[pick]); b.querySelector('#rsErr').textContent = e.message; }
      };
    });
  }

  // ---- Inbox: files you drop into Dropbox → Apps → Deeptimemaze-Crate → Inbox are imported once, by whichever device sees them first
  async function inbox() {
    const own = `/inbox/.importing-${SY.st.dev}`;
    if (SY.st.inboxMade !== 2) {      // the folders exist from the start, so looking in them never comes back "not found"
      for (const path of ['/Inbox', '/Inbox/Not imported', own, '/changes', '/snapshots']) await dbx('files/create_folder_v2', {path}).catch(() => {});
      SY.st.inboxMade = 2; await sSave();
    }
    const files = [...await dbxList(own), ...await dbxList('/Inbox')];
    if (SY.st.inboxRetry !== APP_VERSION) {         // this version may know files an older one couldn't read
      files.push(...await dbxList('/Inbox/Not imported'));
      SY.st.inboxRetry = APP_VERSION; await sSave();
    }
    let n = 0;
    for (const f of files) {
      let path = f.path_lower;
      if (!path.startsWith(own)) {
        try { path = (await dbx('files/move_v2', {from_path: f.path_lower, to_path: `${own}/${f.name}`, autorename: true})).metadata.path_lower; }
        catch (e) { continue; }           // another device took it
      }
      hud('Importing ' + f.name + '…');
      const bytes = await dbxDown(path), file = new File([bytes], f.name);
      let msg = null, err = '';
      try { msg = await importFile(file); } catch (e) { err = e.message || String(e); console.warn('inbox', f.name, e); }
      if (msg) {
        await dbxUp(`/archive/${today()}-${f.name.replace(/[^\w.\-]+/g, '_')}.ccs`, await sealBytes(new Uint8Array(bytes), 'CRB1'));
        await dbxDel(path); n++;
        SY.log.unshift({at: Date.now(), name: f.name, msg, ok: 1}); toast(`Imported from Dropbox: ${f.name} · ${msg}`);
      } else {
        await dbx('files/move_v2', {from_path: path, to_path: `/Inbox/Not imported/${f.name}`, autorename: true}).catch(() => {});
        SY.log.unshift({at: Date.now(), name: f.name, msg: 'not imported: ' + (err || 'Crate doesn’t recognise this file') + ' (moved to Inbox/Not imported)'});
      }
    }
    return n;
  }
  async function importFile(file) {
    const txt = await readText(file), head = txt.split(/\r?\n/)[0] || '';
    if (/\.json$/i.test(file.name) || /^\s*\{/.test(txt)) {
      let j = null; try { j = JSON.parse(txt); } catch (e) {}
      if (!j || !j.crate || !isObj(j.data) || !j.data.vinylRecs2) return null;
      setUndo('restore', ''); adopt(j.data, 'restore');
      const msg = `a Crate backup from ${j.crate.at ? when(Date.parse(j.crate.at)) : 'an unknown date'}: ${recs.length} records`;
      noteUndo('Restored ' + msg + '.'); return msg;
    }
    if (!/\.csv$/i.test(file.name)) return null;
    const cols = head.toLowerCase().split(',').map(c => c.replace(/"/g, '').trim()), has = c => cols.includes(c);
    if (has('setlist id')) {
      const g = stageGigs(txt); if (!g || !g.length) return null;
      if (gigs.length > 10 && g.length < gigs.length / 2) throw new Error(`it has ${g.length} concerts, fewer than half of your ${gigs.length}. If that’s right, choose it on Data → Collection → Concerts`);
      gigs = g; saveGigs(); return `${g.length} concerts`;
    }
    // a Discogs collection export (or Crate's own CSV): it replaces the collection, so it must look like one and be whole
    if (!has('release_id') || !has('artist') || !has('title')) { const m = tdImport(txt); return m ? `matched ${m.hit} of ${m.albums} Tidal albums` : null; }
    const r = stage(txt); if (!r || !r.length) return null;
    if (recs.length > 20 && r.length < recs.length / 2) throw new Error(`it has ${r.length} records, fewer than half of your ${recs.length}. If that’s right, import it on Data → Collection`);
    staged = r; return finishImport();
  }

  // ---- what you see: a line under the page title, and a card on Data → App → Sync
  function hud(busy) {
    if (busy) SY.status = busy;
    const el = document.getElementById('synch'), st = SY.st;
    if (el) {
      const t = !st?.auth ? '' : !SY.key ? 'Sync: passphrase needed' : SY.busy ? (busy || SY.status) : SY.err ? 'Sync problem' : st.lastSync ? `Synced ${new Date(st.lastSync).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})}` : '';
      el.textContent = t; el.classList.toggle('bad', !!(st?.auth && (SY.err || !SY.key)) && !SY.busy); el.classList.toggle('run', SY.busy); el.title = SY.err || '';
      if (t && SY.key && !SY.busy && !SY.err) outboxCount().then(n => { if (n && el.textContent === t) el.textContent = `${t} · ${n} waiting`; }).catch(() => {});
    }
    if (document.getElementById('sycard') && !SY.busy) card();
  }
  const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : when(t); };
  async function card() {
    const el = document.getElementById('sycard'); if (!el || !SY.st) return;
    const st = SY.st, row = (a, b) => `<div class="syrow"><span>${a}</span><span>${b}</span></div>`;
    if (!st.auth) {
      el.innerHTML = `<p>Keep your devices in step and your collection backed up, in your own Dropbox. Everything is encrypted with a passphrase only you know.</p>
        <p class="mute">Crate gets a folder of its own (Dropbox → Apps → ${DBX_FOLDER}) and can’t see the rest of your Dropbox.</p>${SY.err ? `<p class="syerr">${esc(SY.err)}</p>` : ''}<button class="btn pri" id="syConnect">Connect Dropbox</button>`;
      el.querySelector('#syConnect').onclick = () => dbxConnect().catch(e => toast(e.message, true));
      return;
    }
    if (!SY.key) {
      el.innerHTML = `<p>Connected to Dropbox. Enter your passphrase to start syncing.</p>${SY.err ? `<p class="syerr">${esc(SY.err)}</p>` : ''}<button class="btn pri" id="syKey">Enter passphrase</button><button class="btn" id="syOff">Disconnect</button>`;
      el.querySelector('#syKey').onclick = () => afterAuth().catch(e => { SY.err = e.message; toast(e.message, true); card(); });
      el.querySelector('#syOff').onclick = async () => { await disconnect(); card(); };
      return;
    }
    const waiting = await outboxCount(), others = Object.values(st.seen || {});
    if (!document.getElementById('sycard')) return;
    el.innerHTML = row('Dropbox', '<b class="syok">Connected</b>') +
      row('This device', `${esc(st.devName)} <button class="sylink" id="syName">rename</button>`) +
      row('Last synced', SY.busy ? esc(SY.status) : ago(st.lastSync)) +
      row('Waiting to upload', `${waiting.toLocaleString('en')} edit${waiting === 1 ? '' : 's'}`) +
      others.map(o => row(esc(o.name), 'last edit ' + ago(o.at))).join('') +
      row('Daily copy', st.snapAt ? `${st.snapAt === today() ? 'today' : esc(st.snapAt)}${st.snapN ? ` · ${st.snapN} kept` : ''}` : 'not yet') +
      (SY.err ? `<p class="syerr">${esc(SY.err)}</p>` : '') +
      (SY.log.length ? `<div class="sylog">${SY.log.slice(0, 5).map(l => `<p><b>${esc(l.name)}</b> · <span class="${l.ok ? 'syok' : 'mute'}">${esc(l.msg)}</span></p>`).join('')}</div>` : '') +
      `<button class="btn pri" id="syNow">Sync now</button><div class="sy2"><button class="btn" id="syRes">Restore…</button><button class="btn" id="syOff">Disconnect</button></div>
      <p class="mute">To import, drop a Discogs, concerts or Tidal CSV, or a Crate backup, into <b>Dropbox → Apps → ${DBX_FOLDER} → Inbox</b>. The next device that syncs imports it and keeps an encrypted copy in “archive”.</p>`;
    el.querySelector('#syNow').onclick = () => { SY.err = ''; syncNow('button'); };
    el.querySelector('#syRes').onclick = restore;
    el.querySelector('#syName').onclick = async () => { const n = prompt('Name this device (as your other devices will show it)', st.devName); if (n && n.trim()) { st.devName = n.trim().slice(0, 40); await sSave(); card(); } };
    el.querySelector('#syOff').onclick = async () => { if (!await ask('Stop syncing on this device? Your collection stays here and in Dropbox.', 'Disconnect')) return; await disconnect(); card(); };
  }
  // before the page reloads after a backup is restored: what changed is recorded and kept to send
  async function settle() { if (!SY.on) return; trackNow(); try { await sFlush(); } catch (e) {} }

  start().catch(e => { console.warn('sync start', e); SY.err = e.message; hud(); });
  return {get on() { return SY.on; }, get connected() { return !!SY.st?.auth; }, card, hud, syncNow, settle, forgetLocal, _SY: SY};
})();

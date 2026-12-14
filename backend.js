/* Supabase backend for Bucket Sealtape Kenari.
   Gives the app the same small interface it used on claude.ai:
   db.collection(name).onSnapshot, db.doc('coll/id').set/delete/onSnapshot,
   assets.upload(blob), downloads.save({filename, data}). */
(() => {
  const cfg = window.BS_CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) { window.BACKEND = null; return; }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const BUCKET = 'foto';
  const PIN_KEY = 'bs-admin-pin';
  const getPin = () => { try { return localStorage.getItem(PIN_KEY) || ''; } catch (e) { return ''; } };
  const ADMIN_COLLS = new Set(['config']);

  /* ---- local cache of every doc, fed by one fetch + realtime + periodic refresh ---- */
  const cache = new Map();          // coll -> Map(id -> data)
  const colSubs = new Map();        // coll -> Set(fn)
  const docSubs = new Map();        // 'coll/id' -> Set(fn)
  const errSubs = new Set();
  let loaded = false;

  const colMap = c => { if (!cache.has(c)) cache.set(c, new Map()); return cache.get(c); };
  function emit(c, id) {
    const m = colMap(c);
    const snap = { docs: [...m.entries()].map(([k, v]) => ({ id: k, data: () => v })), metadata: { fromCache: !loaded } };
    (colSubs.get(c) || []).forEach(fn => { try { fn(snap); } catch (e) { console.error(e); } });
    const key = c + '/' + id;
    if (id != null) (docSubs.get(key) || []).forEach(fn => fn(docSnap(c, id)));
  }
  function docSnap(c, id) { const v = colMap(c).get(id); return { exists: v !== undefined, data: () => v }; }
  function emitAll() {
    for (const c of new Set([...cache.keys(), ...colSubs.keys()])) emit(c, null);
    for (const key of docSubs.keys()) { const [c, ...r] = key.split('/'); const id = r.join('/'); (docSubs.get(key) || []).forEach(fn => fn(docSnap(c, id))); }
  }

  async function fetchAll() {
    const rows = []; const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await sb.from('docs').select('coll,id,data').range(from, from + page - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < page) break;
    }
    const fresh = new Map();
    for (const r of rows) { if (!fresh.has(r.coll)) fresh.set(r.coll, new Map()); fresh.get(r.coll).set(r.id, r.data); }
    for (const c of new Set([...cache.keys(), ...fresh.keys()])) cache.set(c, fresh.get(c) || new Map());
    loaded = true; emitAll();
  }
  let refreshing = null;
  const refresh = () => refreshing || (refreshing = fetchAll().catch(e => { errSubs.forEach(fn => fn({ code: e.message || 'network' })); }).finally(() => { refreshing = null; }));

  sb.channel('docs-all')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
      if (p.eventType === 'DELETE') { const o = p.old || {}; if (o.coll && o.id) { colMap(o.coll).delete(o.id); emit(o.coll, o.id); } else refresh(); return; }
      const n = p.new; colMap(n.coll).set(n.id, n.data); emit(n.coll, n.id);
    })
    .subscribe();
  setInterval(refresh, 30000);
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

  const split = path => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
  const db = {
    collection(c) {
      return { onSnapshot(fn, err) { if (!colSubs.has(c)) colSubs.set(c, new Set()); colSubs.get(c).add(fn); if (err) errSubs.add(err); if (loaded) emit(c, null); else refresh(); return () => colSubs.get(c).delete(fn); } };
    },
    doc(path) {
      const [c, id] = split(path);
      return {
        async set(data) {
          if (ADMIN_COLLS.has(c)) {
            const { error } = await sb.rpc('admin_set', { p_pin: getPin(), p_coll: c, p_id: id, p_data: data });
            if (error) throw error;
          } else {
            const { error } = await sb.from('docs').insert({ coll: c, id, data });
            if (error) throw error;
          }
          colMap(c).set(id, data); emit(c, id);
        },
        async delete() {
          const { error } = await sb.rpc('admin_delete', { p_pin: getPin(), p_coll: c, p_id: id });
          if (error) throw error;
          colMap(c).delete(id); emit(c, id);
        },
        onSnapshot(fn, err) { const key = c + '/' + id; if (!docSubs.has(key)) docSubs.set(key, new Set()); docSubs.get(key).add(fn); if (loaded) fn(docSnap(c, id)); else refresh(); return () => docSubs.get(key).delete(fn); }
      };
    }
  };

  const assets = {
    async upload(blob) {
      const d = new Date(), id = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(id, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) throw error;
      return { id };
    }
  };
  const imgUrl = id => sb.storage.from(BUCKET).getPublicUrl(id).data.publicUrl;

  const downloads = {
    async save({ filename, data }) {
      const url = URL.createObjectURL(data), a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
  };

  async function adminCheck(pin) {
    const { data, error } = await sb.rpc('admin_check', { p_pin: pin });
    return !error && data === true;
  }
  function setPin(pin) { try { pin ? localStorage.setItem(PIN_KEY, pin) : localStorage.removeItem(PIN_KEY); } catch (e) {} }

  window.BACKEND = { db, assets, downloads, imgUrl, adminCheck, getPin, setPin };
})();

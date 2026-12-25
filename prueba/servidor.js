/* =====================================================================
 *  🍳 Cooking · Nivel 2 — «el servidor dentro de la página»
 *
 *  Aquí corre en el navegador el MISMO código que la app de Apps Script (Código.gs y CanalesDB.gs),
 *  pero en vez de pedir cada cosa a Google trabaja con una copia de los datos en memoria y guarda
 *  en Supabase solo lo que cambia. Quien entra lo decide Supabase (la familia, con mt_es_familia()).
 *  Este archivo lo genera build.js: no lo edites a mano.
 * ===================================================================== */
var SERVIDOR = (function () {

var CONF = { url: '', key: '', appUrl: '' };
var SB = null;                 // cliente de supabase-js (sesión, tiempo real, archivos y funciones)
var TRABAJOS_ = [];            // fotos de Storage que hay que borrar tras guardar

/* ---------------- Lo justo de Apps Script para que Código.gs funcione aquí ---------------- */
var FMT_ = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
var Utilities = {
  formatDate: function (d, tz, fmt) {
    var p = {}; FMT_.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return fmt.replace(/'T'/g, 'T').replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
  },
  getUuid: function () { return (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function () { return Math.floor(Math.random() * 16).toString(16); }); },
  sleep: function () {}
};
var LockService = { getScriptLock: function () { return { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {}, hasLock: function () { return true; } }; } };
var CACHE_ = {};
var CacheService = { getScriptCache: function () { return {
  get: function (k) { return CACHE_[k] || null; }, put: function (k, v) { CACHE_[k] = v; }, remove: function (k) { delete CACHE_[k]; },
  getAll: function (ks) { var o = {}; ks.forEach(function (k) { if (CACHE_[k]) o[k] = CACHE_[k]; }); return o; }, putAll: function (o) { Object.assign(CACHE_, o); } }; } };
var PropertiesService = { getScriptProperties: function () { return {
  getProperty: function (k) { return (k === 'USAR_SUPABASE' || k === 'CANALES_SUPABASE') ? 'si' : null; },
  setProperty: function () {}, deleteProperty: function () {} }; } };
var SpreadsheetApp = { getActive: function () { return { getId: function () { return 'cooking'; }, getSheetByName: function () { return null; } }; }, flush: function () {}, openById: function () { throw new Error('En la web no hay hojas de Google'); } };
var ScriptApp = { getService: function () { return { getUrl: function () { return CONF.appUrl; } }; } };
var Session = { getScriptTimeZone: function () { return 'Europe/Madrid'; } };
// Borrar una foto: las de Supabase las borra la web; las antiguas de Drive se quedan en tu Drive
var DriveApp = { getFileById: function (id) { return { setTrashed: function () {
  id = String(id || '');
  if (/^sb:/.test(id)) TRABAJOS_.push(id.slice(3));
} }; } };
var UrlFetchApp = { fetch: function () { throw new Error('Esto lo hace la función de Supabase'); }, fetchAll: function () { throw new Error('Esto lo hace la función de Supabase'); } };
var HtmlService = {};

/* ===================== CanalesDB.gs y Código.gs (tal cual) ===================== */

/**
 * 🗄️ CanalesDB.gs — los canales de cocina (pestaña «Youtube» de Conocimientos) desde Supabase.
 *
 * Conocimientos ya no guarda sus datos en la hoja, sino en Supabase. Cooking lee y escribe ahí los canales:
 * este archivo «se hace pasar» por la pestaña Youtube, así el resto de Codigo.gs sigue igual.
 * Las recetas, el plan, etc. de Cooking siguen en su hoja de siempre: esto solo afecta a los canales.
 *
 * Activar / desactivar: Propiedades del script ›  CANALES_SUPABASE = si   (vacío = la hoja de Conocimientos, como antes)
 * Necesita también:      SUPABASE_URL  y  SUPABASE_KEY (la clave secreta, la misma que en Conocimientos).
 */
const DB_DEF_ = {
  Youtube: { tabla: 'conocimientos_youtube', pk: 'id', grupo: 'C', tipos: { valoracion: 'num' },
    cols: ['id','nombre','url','tema','estado','valoracion','favorito','notas','creado','fuente_id'] }
};

/* 🍳 Las pestañas de Cooking en Supabase (tablas cooking_*). Activar: Propiedades del script › USAR_SUPABASE = si
 * Los textos se guardan tal cual; al leerlos, lo que parece un número vuelve como número ('auto'), igual que hace la hoja. */
const COOK_INT_ = { id: 'int', receta_id: 'int', orden: 'int' };
const COOK_DEF_ = {
  Recetas: ['id','nombre','descripcion','raciones','t_prep','t_coc','t_total','dificultad','grupos','cocina','aparatos','utensilios',
    'presentacion','consejos','conservacion','kcal','proteinas','nutri_nota','foto','foto_id','fuente','creado','actualizado','por',
    'enlaces','momentos','equipo','version'],
  Ingredientes: ['id','receta_id','bloque','cantidad','unidad','ingrediente','nota','orden'],
  Metodos: ['id','receta_id','metodo','temperatura','tiempo','fuego','notas','orden'],
  Pasos: ['id','receta_id','metodo','orden','texto','temperatura','tiempo','fuego','foto','foto_id'],
  Fotos: ['id','receta_id','url','file_id','pie','orden'],
  Notas: ['id','receta_id','persona','tipo','texto','valoracion','fecha'],
  Plan: ['id','fecha','momento','receta_id','texto','personas','nota','por','compra'],
  Trucos: ['id','titulo','texto','tema','quien','donde','enlace','receta_id','por','fecha'],
  Equipo: ['id','clase','nombre','tipo','marca','modelo','estado','ubicacion','fecha_compra','tienda','precio','garantia',
    'manual','enlace','foto','foto_id','notas','por','actualizado'],
  Config: ['clave','valor']
};
Object.keys(COOK_DEF_).forEach(n => {
  const cols = COOK_DEF_[n], pk = n === 'Config' ? 'clave' : 'id', tipos = {};
  cols.forEach(c => { if (COOK_INT_[c]) tipos[c] = 'int'; });
  DB_DEF_[n] = { tabla: 'cooking_' + n.toLowerCase(), pk: pk, grupo: 'K', tipos: tipos, tipoDef: 'auto', cols: cols,
    orden: 'pos.asc.nullslast,' + pk + '.asc' };
});
const COOK_PROP_ = 'USAR_SUPABASE';
let COOK_ON_ = null;
/* ¿Usa Cooking Supabase para sus propios datos? (se mira una vez por ejecución) */
function cocinaDB_() {
  if (COOK_ON_ === null) {
    try { COOK_ON_ = String(PropertiesService.getScriptProperties().getProperty(COOK_PROP_) || '').trim().toLowerCase() === 'si'; }
    catch (e) { COOK_ON_ = false; }
  }
  return COOK_ON_;
}
function dbTipo_(def, c) { return def.tipos[c] || def.tipoDef || 'text'; }
function dbCab_(n) { return (DB_DEF_[n].cols || []).slice(); }
function dbGrupo_(g) { return Object.keys(DB_DEF_).filter(k => DB_DEF_[k].grupo === g); }
function dbNombre_(k) { return DB_DEF_[k] ? k.replace(/^B:/, '') : k; }
const DB_TZ_ = 'Europe/Madrid';
let DB_ = {};            // pestañas cargadas en esta ejecución: { nombre: { cab, rows, ids, orig } }
let DB_ON_ = null;
const DB_PROP_ = 'CANALES_SUPABASE';

/* ¿Está activado Supabase? (se mira una vez por ejecución) */
function dbActivo_() {
  if (DB_ON_ === null) {
    try { DB_ON_ = String(PropertiesService.getScriptProperties().getProperty(DB_PROP_) || '').trim().toLowerCase() === 'si'; }
    catch (e) { DB_ON_ = false; }
  }
  return DB_ON_;
}

/* ---------- conexión ---------- */
function dbConf_() {
  const p = PropertiesService.getScriptProperties();
  const url = String(p.getProperty('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
  const key = String(p.getProperty('SUPABASE_KEY') || '').trim();
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(url) || !key) throw new Error('Supabase no está configurado: faltan SUPABASE_URL o SUPABASE_KEY en Propiedades del script');
  return { url: url, key: key };
}
function dbPet_(metodo, ruta, cuerpo, extra) {
  const c = dbConf_();
  const h = { apikey: c.key };
  if (/^eyJ/.test(c.key)) h.Authorization = 'Bearer ' + c.key;
  Object.assign(h, extra || {});
  const o = { url: c.url + '/rest/v1/' + ruta, method: metodo, muteHttpExceptions: true, headers: h };
  if (cuerpo !== undefined) { o.contentType = 'application/json'; o.payload = JSON.stringify(cuerpo); }
  return o;
}
function dbComprueba_(r, que) {
  const code = r.getResponseCode();
  if (code >= 300) throw new Error('Base de datos (' + que + '): ' + code + ' ' + r.getContentText().slice(0, 300));
  return r;
}

/* ---------- de la base de datos a «celdas» (como las devolvería la hoja) y al revés ---------- */
function dbACelda_(v, tipo) {
  if (v === null || v === undefined) return tipo === 'activo' ? 'si' : '';
  switch (tipo) {
    case 'etiq': case 'mails': return Array.isArray(v) ? v.join(', ') : String(v);
    case 'ids': return Array.isArray(v) ? v.join(',') : String(v);
    case 'bool': return v ? 'si' : '';
    case 'activo': return v ? 'si' : 'no';
    case 'ts': return String(v).replace(' ', 'T').slice(0, 19);
    case 'ts_': return String(v).replace('T', ' ').slice(0, 19);
    case 'date': return String(v).slice(0, 10);
    case 'int': case 'num': return typeof v === 'number' ? v : Number(v);
    case 'auto': { const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s; }
    default: return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
}
function dbFecha_(s) {
  s = String(s).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s;
}
function dbABase_(v, tipo) {
  const vacio = v === '' || v === null || v === undefined;
  const esFecha = Object.prototype.toString.call(v) === '[object Date]';
  switch (tipo) {
    case 'etiq': return vacio ? [] : String(v).split(',').map(x => x.trim().replace(/^#/, '')).filter(Boolean);
    case 'mails': return vacio ? [] : String(v).split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    case 'ids': return vacio ? [] : String(v).split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    case 'bool': return vacio ? false : /^(si|sí|1|true|x|yes)$/i.test(String(v).trim());
    case 'activo': return vacio ? true : !/^(no|n|0|false|baja)$/i.test(String(v).trim());
    case 'mail': return vacio ? null : (String(v).toLowerCase().trim() || null);
    case 'int': case 'num': {
      if (vacio) return null;
      const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
      return isNaN(n) ? null : (tipo === 'int' ? Math.round(n) : n);
    }
    case 'date': {
      if (vacio) return null;
      const s = esFecha ? Utilities.formatDate(v, DB_TZ_, 'yyyy-MM-dd') : dbFecha_(v);
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
    }
    case 'ts': case 'ts_': {
      if (vacio) return null;
      let s = esFecha ? Utilities.formatDate(v, DB_TZ_, 'yyyy-MM-dd HH:mm:ss') : String(v).trim().replace('T', ' ');
      const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(.*)$/);
      if (m) s = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) + m[4];
      return /^\d{4}-\d{2}-\d{2}( \d{1,2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(s) ? s : null;
    }
    default:
      if (vacio) return null;
      if (esFecha) return Utilities.formatDate(v, DB_TZ_, 'yyyy-MM-dd');   // como la ve la app al leer la hoja
      if (typeof v === 'string' && v.charAt(0) === "'") return v.slice(1) === '' ? null : v.slice(1);   // ' delante = «texto tal cual» en la hoja
      return String(v);
  }
}
/* Una fila de «celdas» → objeto para la base de datos (null si la fila está vacía o le falta la clave) */
function dbFilaABase_(nombre, cab, fila) {
  const def = DB_DEF_[nombre], o = {};
  let algo = false;
  cab.forEach((c, i) => { const v = fila[i]; if (v !== '' && v !== null && v !== undefined) algo = true; o[c] = dbABase_(v, dbTipo_(def, c)); });
  if (!algo) return null;
  if (def.pk) {
    if (o[def.pk] === null || String(o[def.pk]).trim() === '') return null;
    if (!def.tipos[def.pk]) o[def.pk] = String(o[def.pk]).trim();
  }
  return o;
}

/* ---------- cargar ---------- */
function dbPeticionesCarga_(nombre, desde) {
  const def = DB_DEF_[nombre];
  return dbPet_('GET', def.tabla + '?select=*&order=' + (def.orden || 'pos.asc'), undefined, { 'Range-Unit': 'items', Range: desde + '-' + (desde + 999) });
}
function dbMeter_(nombre, filasBase) {
  const def = DB_DEF_[nombre], cab = dbCab_(nombre);
  const st = { cab: cab, rows: [], ids: [], orig: {} };
  (filasBase || []).forEach(r => {
    const fila = cab.map(c => dbACelda_(r[c], dbTipo_(def, c)));
    st.rows.push(fila);
    const k = def.pk ? String(r[def.pk]) : String(r.id);
    st.ids.push(def.pk ? null : r.id);
    const o = dbFilaABase_(nombre, cab, fila);
    if (o) st.orig[k] = JSON.stringify(o);
  });
  DB_[nombre] = st;
}
/* Trae de Supabase las pestañas que falten (todas a la vez, en paralelo) */
function dbCarga_(nombres) {
  const faltan = nombres.filter(n => !DB_[n] && DB_DEF_[n]);
  if (!faltan.length) return;
  const locales = faltan.filter(n => !DB_DEF_[n].tabla);
  locales.forEach(n => { DB_[n] = { cab: dbCab_(n), rows: [], ids: [], orig: {}, local: true }; });
  let pend = faltan.filter(n => DB_DEF_[n].tabla).map(n => ({ n: n, desde: 0, filas: [] }));
  while (pend.length) {
    const rs = UrlFetchApp.fetchAll(pend.map(p => dbPeticionesCarga_(p.n, p.desde)));
    const sigue = [];
    rs.forEach((r, i) => {
      const p = pend[i];
      dbComprueba_(r, 'leer ' + p.n);
      const L = JSON.parse(r.getContentText() || '[]');
      p.filas = p.filas.concat(L);
      if (L.length === 1000) { p.desde += 1000; sigue.push(p); } else dbMeter_(p.n, p.filas);
    });
    pend = sigue;
  }
}
function dbStore_(nombre) {
  const g = DB_DEF_[nombre] && DB_DEF_[nombre].grupo;
  if (!DB_[nombre] && DB_DEF_[nombre]) dbCarga_(g === 'B' || g === 'K' ? dbGrupo_(g) : [nombre]);   // Cooking se carga entero, en paralelo (10 tablas)
  if (!DB_[nombre]) throw new Error('No conozco la pestaña «' + nombre + '»');
  return DB_[nombre];
}
/* Olvida lo cargado (la siguiente lectura vuelve a traerlo fresco de Supabase). Antes guarda lo pendiente. */
function dbRecargar_() { if (!dbActivo_() && !cocinaDB_()) return; dbFlush_(); DB_ = {}; }

/* ---------- guardar: solo lo que ha cambiado (si no hay nada cargado, no hace nada) ---------- */
function dbFlush_() {
  Object.keys(DB_).forEach(nombre => {
    const st = DB_[nombre], def = DB_DEF_[nombre];
    if (!st || st.local || !def.tabla) return;
    const ahora = {}, upserts = [], inserts = [], insertIdx = [];
    const vistos = {};
    st.rows.forEach((fila, i) => {
      const o = dbFilaABase_(nombre, st.cab, fila);
      if (!o) return;
      if (def.pk) {
        const k = o[def.pk];
        if (vistos[k]) return;            // clave repetida: vale la primera (como hace la app)
        vistos[k] = 1;
        const ser = JSON.stringify(o);
        ahora[k] = ser;
        if (st.orig[k] !== ser) upserts.push(o);
      } else {
        const id = st.ids[i];
        if (id !== null && id !== undefined && id !== '') {
          const k = String(id);
          if (vistos[k]) { inserts.push(o); insertIdx.push(i); return; }
          vistos[k] = 1;
          const ser = JSON.stringify(o);
          ahora[k] = ser;
          if (st.orig[k] !== ser) upserts.push(Object.assign({ id: id }, o));
        } else { inserts.push(o); insertIdx.push(i); }
      }
    });
    const borrar = Object.keys(st.orig).filter(k => ahora[k] === undefined);
    const pk = def.pk || 'id';
    for (let i = 0; i < upserts.length; i += 500) {
      const p = dbPet_('POST', def.tabla + '?on_conflict=' + pk, upserts.slice(i, i + 500), { Prefer: 'resolution=merge-duplicates,return=minimal' });
      dbComprueba_(UrlFetchApp.fetch(p.url, p), 'guardar ' + nombre);
    }
    if (inserts.length) {
      const p = dbPet_('POST', def.tabla, inserts, { Prefer: 'return=representation' });
      const r = dbComprueba_(UrlFetchApp.fetch(p.url, p), 'añadir ' + nombre);
      const vuelta = JSON.parse(r.getContentText() || '[]');
      vuelta.forEach((row, j) => { const i = insertIdx[j]; st.ids[i] = row.id; const o = dbFilaABase_(nombre, st.cab, st.rows[i]); if (o) ahora[String(row.id)] = JSON.stringify(o); });
    }
    for (let i = 0; i < borrar.length; i += 50) {
      const trozo = borrar.slice(i, i + 50);
      const lista = def.pk ? trozo.map(v => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') : trozo.join(',');
      const p = dbPet_('DELETE', def.tabla + '?' + pk + '=in.' + encodeURIComponent('(' + lista + ')'), undefined, { Prefer: 'return=minimal' });
      dbComprueba_(UrlFetchApp.fetch(p.url, p), 'borrar ' + nombre);
    }
    st.orig = ahora;
  });
}

/* Lo que se escribe en una celda, como lo guardaría la hoja: un ' delante significa «texto tal cual» y no se guarda */
function dbEscrito_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' && v.charAt(0) === "'") return v.slice(1);
  return v;
}
/* ---------- la «pestaña» y sus «rangos» (lo justo que usa Code.gs) ---------- */
function dbUltima_(st) { let n = st.rows.length; while (n > 0 && st.rows[n - 1].every(v => v === '' || v === null || v === undefined)) n--; return n; }
function dbHoja_(nombre) {
  const S = () => dbStore_(nombre);
  const cambia = () => { if (typeof invalidaHoja_ === 'function') invalidaHoja_(nombre); };
  const asegura = (fila) => { const st = S(); while (st.rows.length < fila - 1) { st.rows.push(st.cab.map(() => '')); st.ids.push(null); } };
  const hoja = {
    __db: true,
    getName: () => dbNombre_(nombre),
    getLastRow: () => dbUltima_(S()) + 1,
    getLastColumn: () => S().cab.length,
    getMaxRows: () => S().rows.length + 1000,
    getMaxColumns: () => S().cab.length,
    getDataRange: () => dbRango_(hoja, nombre, 1, 1, dbUltima_(S()) + 1, S().cab.length, cambia, asegura),
    getRange: (f, c, nf, nc) => {
      if (typeof f === 'string') return dbRango_(hoja, nombre, 1, 1, 1, 1, cambia, asegura);   // notación A1: solo se usa para formatos
      return dbRango_(hoja, nombre, f, c, nf || 1, nc || 1, cambia, asegura);
    },
    appendRow: (vals) => { const st = S(), n = dbUltima_(st); asegura(n + 2); st.rows[n] = st.cab.map((_, i) => dbEscrito_(vals[i])); st.ids[n] = null; cambia(); return hoja; },
    deleteRow: (f) => { const st = S(); if (f >= 2) { st.rows.splice(f - 2, 1); st.ids.splice(f - 2, 1); } cambia(); return hoja; },
    deleteRows: (f, n) => { const st = S(); if (f >= 2) { st.rows.splice(f - 2, n); st.ids.splice(f - 2, n); } cambia(); return hoja; },
    setFrozenRows: () => hoja, insertColumnsAfter: () => hoja, setTabColor: () => hoja
  };
  return hoja;
}
function dbRango_(hoja, nombre, f, c, nf, nc, cambia, asegura) {
  const S = () => dbStore_(nombre);
  const celda = (r, k) => {
    const st = S();
    if (r === 1) return st.cab[k - 1] === undefined ? '' : st.cab[k - 1];
    const fila = st.rows[r - 2];
    return fila && fila[k - 1] !== undefined ? fila[k - 1] : '';
  };
  const pon = (r, k, v) => {
    if (r < 2) return;                       // la cabecera no se toca
    const st = S();
    if (k > st.cab.length) return;           // columnas que la base de datos no tiene
    asegura(r);
    st.rows[r - 2][k - 1] = dbEscrito_(v);
  };
  const rango = {
    getValues: () => { const out = []; for (let i = 0; i < nf; i++) { const fila = []; for (let j = 0; j < nc; j++) fila.push(celda(f + i, c + j)); out.push(fila); } return out; },
    getValue: () => celda(f, c),
    setValues: (vals) => { vals.forEach((fila, i) => fila.forEach((v, j) => pon(f + i, c + j, v))); cambia(); return rango; },
    setValue: (v) => { for (let i = 0; i < nf; i++) for (let j = 0; j < nc; j++) pon(f + i, c + j, v); cambia(); return rango; },
    clearContent: () => { for (let i = 0; i < nf; i++) for (let j = 0; j < nc; j++) if (f + i >= 2 && f + i - 2 < S().rows.length) pon(f + i, c + j, ''); cambia(); return rango; },
    getRow: () => f, getColumn: () => c, getNumRows: () => nf, getNumColumns: () => nc
  };
  // formatos, colores, negritas…: no significan nada en la base de datos
  return new Proxy(rango, { get(t, k) { if (k in t) return t[k]; return function () { return rango; }; } });
}

/* ▶ Ejecutar a mano para comprobar: carga todo de Supabase y dice cuántas filas hay de cada cosa */
function probarBaseDatos() {
  if (!dbActivo_() && !cocinaDB_()) { console.log('Ni USAR_SUPABASE ni CANALES_SUPABASE están en «si»: la app usa las hojas'); return; }
  const t0 = Date.now();
  const todas = Object.keys(DB_DEF_).filter(k => DB_DEF_[k].tabla && (DB_DEF_[k].grupo === 'K' ? cocinaDB_() : dbActivo_()));
  dbCarga_(todas);
  const txt = '🗄️ Supabase cargado en ' + (Date.now() - t0) + ' ms\n' + todas.map(n => '  ' + n + ': ' + dbUltima_(DB_[n]) + ' filas').join('\n');
  console.log(txt);
  return txt;
}

/* Bloqueo que, con Supabase, trae los datos frescos al cogerlo y guarda los cambios al soltarlo */
function dbLock_() {
  const l = LockService.getScriptLock();
  if (!dbActivo_()) return l;
  return {
    waitLock: ms => { l.waitLock(ms); dbRecargar_(); },
    tryLock: ms => { const ok = l.tryLock(ms); if (ok) dbRecargar_(); return ok; },
    hasLock: () => l.hasLock(),
    releaseLock: () => { try { dbFlush_(); } finally { l.releaseLock(); } }
  };
}


/**
 * COOKING — app web (antes "Mis Recetas") sobre la hoja de Google "Recetas"
 * Cada receta tiene una columna "version" (vacía = mi versión; si no, el cocinero, canal o libro).
 * Pestañas: Recetas, Ingredientes, Metodos, Pasos, Fotos, Notas, Trucos, Plan, Equipo (aparatos y utensilios), Config
 * La interfaz va partida en Index + App1, App2, App3, App4, App5 y Fotos (archivos pequeños, fáciles de copiar).
 *
 * VERSIÓN RÁPIDA:
 *  - Cada pestaña se lee UNA sola vez por ejecución (memoria) y las escrituras tocan solo las filas que cambian.
 *  - La carga inicial sale de una caché del servidor (se invalida sola al cambiar algo) y, si el móvil ya
 *    tiene los datos, el servidor solo contesta "no ha cambiado nada".
 *  - Al guardar, el servidor devuelve solo lo que ha cambiado (no todas las pestañas).
 *  - Subir una foto ya no bloquea al resto de la familia mientras se sube a Drive.
 */
const TABLAS = ['Recetas', 'Ingredientes', 'Metodos', 'Pasos', 'Fotos', 'Notas', 'Trucos', 'Plan', 'Equipo'];
const NUMEROS = ['id', 'receta_id', 'raciones', 't_prep', 't_coc', 't_total', 'kcal', 'proteinas', 'orden', 'cantidad', 'valoracion'];

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Cooking')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
/** Enlace de la app desplegada, para compartirlo con la familia */
function urlApp() { return ScriptApp.getService().getUrl(); }
function include(nombre) { return HtmlService.createHtmlOutputFromFile(nombre).getContent(); }

/* ---------- ACCESO RÁPIDO A LAS HOJAS (memoria solo durante esta ejecución) ---------- */
let SS_ = null, HOJAS_ = {}, VAL_ = {};
function ss_() { return SS_ || (SS_ = SpreadsheetApp.getActive()); }
/** La pestaña: de la hoja o, con USAR_SUPABASE = si, de Supabase (CanalesDB.gs la «hace pasar» por pestaña) */
function hoja_(n) {
  if (!(n in HOJAS_)) HOJAS_[n] = (cocinaDB_() && DB_DEF_[n] && DB_DEF_[n].grupo === 'K') ? dbHoja_(n) : ss_().getSheetByName(n);
  return HOJAS_[n];
}
function txt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : v;
}
/** Todos los valores de una pestaña (una sola lectura por ejecución) */
function vals_(n) {
  if (VAL_[n] === undefined) {
    const h = hoja_(n);
    VAL_[n] = (h && h.getLastColumn() >= 1 && h.getLastRow() >= 1) ? h.getDataRange().getValues() : [];
  }
  return VAL_[n];
}
function inval_(n) { delete VAL_[n]; }
/** Filas con datos: [{f: nº de fila en la hoja, o: objeto}] */
function filasDe_(n) {
  const v = vals_(n); if (v.length < 2) return [];
  const cab = v[0], out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i]; if (r[0] === '' || r[0] === null) continue;
    const o = {}; for (let j = 0; j < cab.length; j++) o[cab[j]] = txt_(r[j]);
    out.push({ f: i + 1, o: o });
  }
  return out;
}
/** Lee una pestaña como lista de objetos */
function leer_(n) { return filasDe_(n).map(x => x.o); }
function cabecera_(n) {
  const v = vals_(n); if (v.length) return v[0].slice();
  const h = hoja_(n); return h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0];
}
function aFila_(cab, o) {
  return cab.map(c => { let v = o[c]; if (v === undefined || v === null) v = '';
    if (NUMEROS.indexOf(c) >= 0 && v !== '' && !isNaN(v)) v = Number(v); return v; });
}
/** Último número usado en una pestaña: el siguiente es este + 1 (la web lo cambia por números provisionales, para poder crear sin conexión) */
function ultId_(n, L) { return (L || leer_(n)).reduce((m, x) => Math.max(m, Number(x.id) || 0), 0); }
function hoy_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function mismo_(a, b) { return String(a) === String(b); }
/** Si faltan columnas en la cabecera, las añade */
function asegurarCols_(n, cols) {
  const h = hoja_(n), cab = cabecera_(n); let falta = false;
  cols.forEach(c => { if (cab.indexOf(c) < 0) { h.getRange(1, h.getLastColumn() + 1).setValue(c); cab.push(c); falta = true; } });
  if (falta) inval_(n);
  return cab;
}

/* ---------- ESCRITURAS POR FILAS (no se reescribe la pestaña entera) ---------- */
/** Sobrescribe filas que ya existen. items: [{f, o}] con el objeto completo */
function escribirFilas_(n, items) {
  if (!items.length) return;
  const cab = cabecera_(n), v = vals_(n), h = hoja_(n);
  items.forEach(it => { v[it.f - 1] = aFila_(cab, it.o); });
  const fs = items.map(x => x.f), a = Math.min.apply(null, fs), b = Math.max.apply(null, fs);
  if (items.length > 2 && (b - a + 1) <= items.length * 4) {
    h.getRange(a, 1, b - a + 1, cab.length).setValues(v.slice(a - 1, b));
  } else {
    items.forEach(it => h.getRange(it.f, 1, 1, cab.length).setValues([v[it.f - 1]]));
  }
}
/** Añade filas nuevas al final, de una vez */
function anadir_(n, objs) {
  if (!objs.length) return;
  const cab = cabecera_(n), v = vals_(n), rows = objs.map(o => aFila_(cab, o));
  const ini = Math.max(v.length, 1) + 1;
  hoja_(n).getRange(ini, 1, rows.length, cab.length).setValues(rows);
  rows.forEach(r => v.push(r));
}
/** Quita las filas cuyo objeto cumpla la condición (por tramos seguidos, de abajo arriba) */
function quitar_(n, pred) {
  const F = filasDe_(n).filter(x => pred(x.o)); if (!F.length) return 0;
  const fs = F.map(x => x.f), h = hoja_(n), v = vals_(n);
  try {
    let i = fs.length - 1;
    while (i >= 0) { let j = i; while (j > 0 && fs[j - 1] === fs[j] - 1) j--; h.deleteRows(fs[j], i - j + 1); i = j - 1; }
  } catch (e) { // p. ej. si no se pueden quitar todas las filas no inmovilizadas: se reescribe la pestaña
    inval_(n); reescribir_(n, leer_(n).filter(o => !pred(o))); return fs.length;
  }
  for (let k = fs.length - 1; k >= 0; k--) v.splice(fs[k] - 1, 1);
  return fs.length;
}
/** Cada objeto con id existente se mezcla en su fila; si no existe, se añade tal cual */
function upsert_(n, objs) {
  const mapa = {}; filasDe_(n).forEach(x => { mapa[String(x.o.id)] = x; });
  const cambios = [], nuevos = [];
  objs.forEach(o => {
    const x = (o.id !== undefined && o.id !== '') ? mapa[String(o.id)] : null;
    if (x) { Object.assign(x.o, o); if (cambios.indexOf(x) < 0) cambios.push(x); } else nuevos.push(o);
  });
  escribirFilas_(n, cambios.map(x => ({ f: x.f, o: x.o })));
  anadir_(n, nuevos);
}
/** Reescritura completa (solo como último recurso) */
function reescribir_(n, filasObj) {
  const h = hoja_(n), cab = cabecera_(n), ult = h.getLastRow(), rows = filasObj.map(o => aFila_(cab, o));
  if (rows.length) h.getRange(2, 1, rows.length, cab.length).setValues(rows);
  if (ult - 1 > rows.length) h.getRange(2 + rows.length, 1, ult - 1 - rows.length, cab.length).clearContent();
  inval_(n);
}

/* ---------- BLOQUEO Y CAMBIO DE VERSIÓN ---------- */
/**
 * Ejecuta fn con el bloqueo. Al terminar avisa de que hay datos nuevos (la caché de carga deja de valer).
 * Con Supabase: al coger el bloqueo se traen los datos frescos y, si fn termina bien, se guarda lo que ha cambiado.
 * Si fn falla a mitad, con Supabase no se guarda nada (con la hoja queda lo que ya se hubiera escrito).
 */
let LOCK_N_ = 0;
function conLock_(ms, fn) {
  if (LOCK_N_ > 0) return fn();                 // ya estamos dentro del bloqueo (p. ej. setConfig desde otra función)
  const l = LockService.getScriptLock(); l.waitLock(ms); VAL_ = {};
  const db = cocinaDB_();
  if (db) { DB_ = {}; HOJAS_ = {}; }
  LOCK_N_++;
  try {
    const res = fn();
    if (db) dbFlush_();
    return res;
  } finally {
    LOCK_N_--;
    try { CacheService.getScriptCache().put('gen', Utilities.getUuid(), 21600); } catch (e) {}
    try { l.releaseLock(); } catch (e) {}
  }
}

/* ---------- CONFIG ---------- */
function getConfig_() {
  const cfg = {}; leer_('Config').forEach(r => { if (r.clave) cfg[r.clave] = r.valor; }); return cfg;
}
function setConfig(clave, valor) {
  return conLock_(20000, function () {
    const h = hoja_('Config'), v = vals_('Config');
    for (let i = 1; i < v.length; i++) if (v[i][0] === clave) { h.getRange(i + 1, 2).setValue(valor); v[i][1] = valor; return getConfig_(); }
    h.appendRow([clave, valor]);
    const row = [clave, valor], w = v[0] ? v[0].length : 2; while (row.length < w) row.push('');
    v.push(row);
    return getConfig_();
  });
}

/* ---------- CARGA INICIAL (con caché) ---------- */
const CH_ = 30000;
function datos_() {
  const d = { config: getConfig_() };
  TABLAS.forEach(t => d[t.toLowerCase()] = leer_(t));
  return d;
}
function genAct_() { try { return CacheService.getScriptCache().get('gen') || '0'; } catch (e) { return '0'; } }
/** Marca de la última modificación de la hoja: si alguien edita a mano, la caché se descarta */
function sello_() { if (cocinaDB_()) return 'db'; try { return String(DriveApp.getFileById(ss_().getId()).getLastUpdated().getTime()); } catch (e) { return ''; } }
function cacheDe_(gen, st) {
  try {
    const ca = CacheService.getScriptCache(), m = ca.get('all_m'); if (!m) return null;
    const o = JSON.parse(m); if (o.gen !== gen || o.st !== st) return null;
    const keys = []; for (let i = 0; i < o.n; i++) keys.push('all_' + o.id + '_' + i);
    const g = ca.getAll(keys); let s = '';
    for (let i = 0; i < o.n; i++) { const p = g[keys[i]]; if (p === undefined || p === null) return null; s += p; }
    return { id: o.id, json: s };
  } catch (e) { return null; }
}
function cachePon_(id, json, gen, st) {
  try {
    const ca = CacheService.getScriptCache(), n = Math.ceil(json.length / CH_); if (n > 60) return;
    const o = {}; for (let i = 0; i < n; i++) o['all_' + id + '_' + i] = json.substr(i * CH_, CH_);
    ca.putAll(o, 1800);
    ca.put('all_m', JSON.stringify({ id: id, n: n, gen: gen, st: st }), 1800);
  } catch (e) {}
}
/**
 * Datos completos como texto JSON: {"ver":"…","d":{…}}.
 * Si el móvil ya tiene esa versión (ver) y no ha cambiado nada: {"ver":"…","igual":1}.
 */
function getAllJson(ver) {
  const gen = genAct_(), st = sello_(), c = st ? cacheDe_(gen, st) : null;
  if (c) return (ver && ver === c.id) ? '{"ver":"' + c.id + '","igual":1}' : '{"ver":"' + c.id + '","d":' + c.json + '}';
  const json = JSON.stringify(datos_()), id = Utilities.getUuid().slice(0, 8);
  if (st) cachePon_(id, json, gen, st);
  return '{"ver":"' + id + '","d":' + json + '}';
}
function getAll() { return datos_(); }

/* ---------- RECETAS ---------- */
/** Sustituye los hijos de una receta (ingredientes, métodos, pasos) tocando solo sus filas */
function reemplazarHijos_(n, recetaId, nuevos) {
  const resto = leer_(n).filter(x => !mismo_(x.receta_id, recetaId));
  let id = ultId_(n, resto.concat(nuevos));
  nuevos.forEach((x, i) => { x.receta_id = recetaId; if (!x.id) x.id = ++id; if (!x.orden) x.orden = i + 1; });
  quitar_(n, x => mismo_(x.receta_id, recetaId));
  anadir_(n, nuevos);
}
function hijosDe_(n, recetaId) { return leer_(n).filter(x => mismo_(x.receta_id, recetaId)); }

/**
 * Guarda la receta. Devuelve solo lo que ha cambiado:
 * {guardada, receta, ing?, met?, pas?} (ing/met/pas solo si se han mandado).
 */
function guardarReceta(r, ingredientes, metodos, pasos) {
  return conLock_(30000, function () {
    const h = hoja_('Recetas');
    asegurarCols_('Recetas', ['momentos', 'equipo', 'version']);
    const cab = cabecera_('Recetas'), F = filasDe_('Recetas');
    const x = r.id ? F.find(y => mismo_(y.o.id, r.id)) : null;
    if (!x) { r.id = ultId_('Recetas', F.map(y => y.o)) + 1; r.creado = hoy_(); }
    r.actualizado = hoy_();
    if (!r.t_total && (r.t_prep || r.t_coc)) r.t_total = (Number(r.t_prep) || 0) + (Number(r.t_coc) || 0);
    if (x) {
      const v = vals_('Recetas'), prev = v[x.f - 1];
      const fila = cab.map((c, k) => r[c] === undefined ? prev[k] : aFila_([c], r)[0]);
      h.getRange(x.f, 1, 1, cab.length).setValues([fila]); v[x.f - 1] = fila;
    } else anadir_('Recetas', [r]);
    if (ingredientes) reemplazarHijos_('Ingredientes', r.id, ingredientes);
    if (metodos) reemplazarHijos_('Metodos', r.id, metodos);
    if (pasos) reemplazarHijos_('Pasos', r.id, pasos);
    const d = { guardada: r.id, receta: leer_('Recetas').find(y => mismo_(y.id, r.id)) };
    if (ingredientes) d.ing = hijosDe_('Ingredientes', r.id);
    if (metodos) d.met = hijosDe_('Metodos', r.id);
    if (pasos) d.pas = hijosDe_('Pasos', r.id);
    return d;
  });
}

function borrarReceta(id) {
  return conLock_(30000, function () {
    quitar_('Recetas', x => mismo_(x.id, id));
    ['Ingredientes', 'Metodos', 'Pasos', 'Fotos', 'Notas'].forEach(t => quitar_(t, x => mismo_(x.receta_id, id)));
    return { borrada: id };
  });
}

/* ---------- FOTOS (se guardan en una carpeta de Drive) ---------- */
function carpetaFotos_() {
  const cfg = getConfig_();
  if (cfg.carpeta_fotos) { try { return DriveApp.getFolderById(cfg.carpeta_fotos); } catch (e) {} }
  const f = DriveApp.createFolder('Recetas - Fotos');
  setConfig('carpeta_fotos', f.getId());
  return f;
}
/** Crea el archivo en Drive (sin bloquear a los demás) y devuelve su id y su enlace */
function subirArchivo_(blob) {
  const file = carpetaFotos_().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return { id: file.getId(), url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600' };
}
/**
 * Sube una foto. tipo: 'principal' (foto del plato), 'galeria' (paso a paso) o 'paso' (foto de un paso concreto).
 * Devuelve solo lo que cambia: {receta} · {paso} · {fotos}.
 */
function subirFoto(recetaId, base64, mime, tipo, pie, pasoId) {
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), mime || 'image/jpeg',
    'receta-' + recetaId + '-' + tipo + '-' + Date.now() + '.jpg');
  return guardarBlob_(recetaId, blob, tipo, pie, pasoId);
}
function guardarBlob_(recetaId, blob, tipo, pie, pasoId) {
  const a = subirArchivo_(blob);
  return conLock_(20000, function () {
    if (tipo === 'principal') {
      const x = filasDe_('Recetas').find(y => mismo_(y.o.id, recetaId));
      if (!x) return {};
      x.o.foto = a.url; x.o.foto_id = a.id; escribirFilas_('Recetas', [x]);
      return { receta: x.o };
    }
    if (tipo === 'paso') {
      const x = filasDe_('Pasos').find(y => mismo_(y.o.id, pasoId));
      if (!x) return {};
      x.o.foto = a.url; x.o.foto_id = a.id; escribirFilas_('Pasos', [x]);
      return { paso: x.o };
    }
    const fs = leer_('Fotos');
    anadir_('Fotos', [{ id: ultId_('Fotos', fs) + 1, receta_id: recetaId, url: a.url, file_id: a.id, pie: pie || '',
      orden: fs.filter(x => mismo_(x.receta_id, recetaId)).length + 1 }]);
    return { fotos: leer_('Fotos') };
  });
}
/**
 * Trae una foto desde un enlace: una imagen directa, un vídeo de YouTube (su miniatura)
 * o una página web (su foto principal, la etiqueta og:image).
 */
function fotoDesdeEnlace(recetaId, url, tipo, pie, pasoId) {
  url = String(url || '').trim(); if (!/^https?:/i.test(url)) url = 'https://' + url;
  const yt = url.match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/)([\w-]{11})/);
  if (yt) url = 'https://img.youtube.com/vi/' + yt[1] + '/hqdefault.jpg';
  const blob = descargarImagen_(url).setName('receta-' + recetaId + '-' + (tipo || 'principal') + '-' + Date.now() + '.jpg');
  return guardarBlob_(recetaId, blob, tipo || 'principal', pie || '', pasoId || '');
}
/** Descarga una imagen: directa o la foto principal (og:image) de una página web */
function descargarImagen_(url) {
  const op = { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36' } };
  let r = UrlFetchApp.fetch(url, op);
  let ct = String(r.getHeaders()['Content-Type'] || r.getHeaders()['content-type'] || '');
  if (!/image/i.test(ct)) {
    const html = r.getContentText();
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/i) ||
              html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if (!m) throw new Error('No he encontrado ninguna foto en esa página');
    r = UrlFetchApp.fetch(m[1].replace(/&amp;/g, '&'), op);
    ct = String(r.getHeaders()['Content-Type'] || r.getHeaders()['content-type'] || '');
    if (!/image/i.test(ct)) throw new Error('No he podido descargar la foto de esa página');
  }
  return r.getBlob();
}
function borrarFotoGaleria(id) {
  let fileId = '';
  const res = conLock_(20000, function () {
    const f = leer_('Fotos').find(x => mismo_(x.id, id));
    if (f && f.file_id) fileId = f.file_id;
    quitar_('Fotos', x => mismo_(x.id, id));
    return { fotos: leer_('Fotos') };
  });
  if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) {} }
  return res;
}

/* ---------- NOTAS, FAVORITAS Y "LA HE HECHO" (por persona) ---------- */
function guardarNota(n) {
  return conLock_(20000, function () {
    const ns = leer_('Notas');
    if (n.id) {
      const existe = ns.some(x => mismo_(x.id, n.id));
      if (!existe && !n.fecha) n.fecha = hoy_();
      upsert_('Notas', [n]);
    } else {
      n.id = ultId_('Notas', ns) + 1;
      if (!n.fecha) n.fecha = hoy_();
      anadir_('Notas', [n]);
    }
    return leer_('Notas');
  });
}
function borrarNota(id) {
  return conLock_(20000, function () { quitar_('Notas', x => mismo_(x.id, id)); return leer_('Notas'); });
}

/** Deja la receta como favorita exactamente de las personas indicadas */
function setFavoritas(recetaId, personas) {
  return conLock_(20000, function () {
    personas = personas || [];
    const ns = leer_('Notas');
    let id = ultId_('Notas', ns);
    const esFav = n => mismo_(n.receta_id, recetaId) && n.tipo === 'favorita';
    const ya = ns.filter(n => esFav(n) && personas.indexOf(n.persona) >= 0).map(n => n.persona);
    quitar_('Notas', n => esFav(n) && personas.indexOf(n.persona) < 0);
    const hoy = hoy_();
    anadir_('Notas', personas.filter(p => ya.indexOf(p) < 0).map(p => ({ id: ++id, receta_id: recetaId, persona: p, tipo: 'favorita', texto: '', fecha: hoy })));
    return leer_('Notas');
  });
}

/* ---------- PLAN DE COMIDAS Y CENAS ---------- */
const PLAN_CAB = ['id', 'fecha', 'momento', 'receta_id', 'texto', 'personas', 'nota', 'por', 'compra'];
function hojaPlan_() {
  let h = hoja_('Plan');
  if (!h) {
    h = ss_().insertSheet('Plan'); HOJAS_['Plan'] = h; inval_('Plan');
    h.getRange(1, 1, 1, PLAN_CAB.length).setValues([PLAN_CAB]); h.setFrozenRows(1); h.getRange('B:B').setNumberFormat('@');
  }
  asegurarCols_('Plan', PLAN_CAB);
  return h;
}
/** Guarda un plato del plan (o varios, si llega una lista). Sin id = nuevo. */
function guardarPlan(p) {
  return conLock_(20000, function () {
    hojaPlan_();
    const L = leer_('Plan'), ids = {};
    let id = ultId_('Plan', L);
    L.forEach(x => { ids[String(x.id)] = 1; });
    const arr = Array.isArray(p) ? p : [p];
    arr.forEach(o => { if (!(o.id && ids[String(o.id)])) o.id = ++id; });
    upsert_('Plan', arr);
    return leer_('Plan');
  });
}
function borrarPlan(id) {
  return conLock_(20000, function () { hojaPlan_(); quitar_('Plan', x => mismo_(x.id, id)); return leer_('Plan'); });
}

/* ---------- COCINA: APARATOS Y UTENSILIOS ---------- */
const EQUIPO_CAB = ['id', 'clase', 'nombre', 'tipo', 'marca', 'modelo', 'estado', 'ubicacion', 'fecha_compra', 'tienda', 'precio', 'garantia',
  'manual', 'enlace', 'foto', 'foto_id', 'notas', 'por', 'actualizado'];
function hojaEquipo_() {
  let h = hoja_('Equipo');
  if (!h) {
    h = ss_().insertSheet('Equipo'); HOJAS_['Equipo'] = h; inval_('Equipo');
    h.getRange(1, 1, 1, EQUIPO_CAB.length).setValues([EQUIPO_CAB]); h.setFrozenRows(1);
    ['I:I', 'K:K', 'L:L'].forEach(c => h.getRange(c).setNumberFormat('@'));
  }
  asegurarCols_('Equipo', EQUIPO_CAB);
  return h;
}
/** Guarda un aparato o utensilio (sin id = nuevo). Devuelve toda la pestaña Equipo. */
function guardarEquipo(o) {
  return conLock_(20000, function () {
    hojaEquipo_();
    const L = leer_('Equipo');
    o.actualizado = hoy_();
    if (o.id && L.some(x => mismo_(x.id, o.id))) upsert_('Equipo', [o]);
    else { o.id = ultId_('Equipo', L) + 1; anadir_('Equipo', [o]); }
    return { equipo: leer_('Equipo'), guardado: o.id };
  });
}
/** Borra un aparato o utensilio y lo quita de las recetas que lo usaban. Devuelve {equipo, recetasCamb}. */
function borrarEquipo(id) {
  let fileId = '';
  const res = conLock_(30000, function () {
    hojaEquipo_();
    const e = leer_('Equipo').find(x => mismo_(x.id, id));
    if (e && e.foto_id) fileId = e.foto_id;
    quitar_('Equipo', x => mismo_(x.id, id));
    let cambiadas = [];
    if (cabecera_('Recetas').indexOf('equipo') >= 0) {
      const items = [];
      filasDe_('Recetas').forEach(x => {
        const v = String(x.o.equipo || '').split(',').map(s => s.trim()).filter(Boolean);
        if (v.indexOf(String(id)) >= 0) { x.o.equipo = v.filter(s => s !== String(id)).join(', '); items.push(x); }
      });
      escribirFilas_('Recetas', items); cambiadas = items.map(x => x.o);
    }
    return { equipo: leer_('Equipo'), recetasCamb: cambiadas };
  });
  if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (err) {} }
  return res;
}
function guardarFotoEquipo_(id, blob) {
  const a = subirArchivo_(blob); let viejo = '';
  const L = conLock_(20000, function () {
    const x = filasDe_('Equipo').find(y => mismo_(y.o.id, id));
    if (!x) throw new Error('No encuentro ese aparato o utensilio');
    if (x.o.foto_id) viejo = x.o.foto_id;
    x.o.foto = a.url; x.o.foto_id = a.id; escribirFilas_('Equipo', [x]);
    return leer_('Equipo');
  });
  if (viejo) { try { DriveApp.getFileById(viejo).setTrashed(true); } catch (err) {} }
  return L;
}
function subirFotoEquipo(id, base64, mime) {
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), mime || 'image/jpeg', 'cocina-' + id + '-' + Date.now() + '.jpg');
  return guardarFotoEquipo_(id, blob);
}
/** Foto desde un enlace: la imagen directa o la foto de la página de la tienda (Amazon, PcComponentes…) */
function fotoEquipoDesdeEnlace(id, url) {
  url = String(url || '').trim(); if (!/^https?:/i.test(url)) url = 'https://' + url;
  const blob = descargarImagen_(url).setName('cocina-' + id + '-' + Date.now() + '.jpg');
  return guardarFotoEquipo_(id, blob);
}

/* ---------- TRUCOS DE COCINA ---------- */
function guardarTruco(t) {
  return conLock_(20000, function () {
    if (!hoja_('Trucos')) {
      const h = ss_().insertSheet('Trucos'); HOJAS_['Trucos'] = h; inval_('Trucos');
      h.appendRow(['id', 'titulo', 'texto', 'tema', 'quien', 'donde', 'enlace', 'receta_id', 'por', 'fecha']);
    }
    const ts = leer_('Trucos');
    if (t.id) { if (ts.some(x => mismo_(x.id, t.id))) upsert_('Trucos', [t]); else anadir_('Trucos', [t]); }
    else { t.id = ultId_('Trucos', ts) + 1; t.fecha = hoy_(); anadir_('Trucos', [t]); }
    return leer_('Trucos');
  });
}
function borrarTruco(id) {
  return conLock_(20000, function () { if (!hoja_('Trucos')) return []; quitar_('Trucos', x => mismo_(x.id, id)); return leer_('Trucos'); });
}

/* ---------- LISTA DE LA COMPRA ---------- */
function nl_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }
/**
 * Añade ingredientes a la Lista Super de la app "Lista de la compra".
 * items: [{nombre, detalle}] · Si el producto ya existe en la lista, lo vuelve a poner como pendiente.
 * Una sola lectura y escrituras agrupadas (antes: una llamada por celda y por producto).
 * Nota: en la app de la compra ya abierta, lo nuevo aparece en menos de un minuto.
 * Quién lo pide: se guarda en «quien» (y «cuando»), así en la lista sale con la carita de quien lo mandó desde Cooking.
 */
function enviarALista(items, receta, persona) {
  const id = getConfig_().lista_compra_id;
  if (!id) throw new Error('Falta lista_compra_id en Config');
  return conLock_(20000, function () {
    const h = SpreadsheetApp.openById(id).getSheetByName('Productos');
    const v = h.getDataRange().getValues(), cab = v[0], c = n => cab.indexOf(n);
    const cL = c('lista'), cN = c('nombre'), cE = c('estado'), cA = c('actualizado'), cV = c('veces'), cNo = c('nota'), cP = c('por'), cQ = c('quien'), cC = c('cuando'), ahora = Date.now();
    const mapa = new Map();
    for (let i = 1; i < v.length; i++) if (v[i][cL] === 'super') { const k = nl_(v[i][cN]); if (k && !mapa.has(k)) mapa.set(k, i); }
    let nuevos = 0, reactivados = 0, yaEstaban = 0;
    const tocadas = [], filasNuevas = [], vistos = new Set();
    items.forEach(it => {
      const k = nl_(it.nombre); if (!k) return;
      const i = mapa.get(k);
      const nota = 'Receta: ' + receta + (it.detalle ? ' (' + it.detalle + ')' : '');
      if (i !== undefined) {
        if (v[i][cE] === 'lista') { yaEstaban++; return; }
        v[i][cE] = 'lista'; v[i][cA] = Date.now();
        if (cV >= 0) v[i][cV] = (Number(v[i][cV]) || 0) + 1;
        if (cNo >= 0) v[i][cNo] = nota;
        if (cP >= 0 && persona) v[i][cP] = persona;
        if (cQ >= 0 && persona) { v[i][cQ] = persona; if (cC >= 0) v[i][cC] = ahora; }
        tocadas.push(i); reactivados++;
      } else if (vistos.has(k)) { yaEstaban++; }
      else {
        vistos.add(k);
        filasNuevas.push(cab.map(col => ({ id: 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 7), lista: 'super', nombre: it.nombre,
          categoria: '', estado: 'lista', cantidad: '1', nota: nota, veces: 1, actualizado: ahora, por: persona || '', supermercado: '', quien: persona || '', cuando: persona ? ahora : '' })[col] || ''));
        nuevos++;
      }
    });
    // Productos que vuelven a la lista: un tramo seguido de filas = una sola escritura
    tocadas.sort((a, b) => a - b);
    const tramos = [];
    tocadas.forEach(i => { const u = tramos[tramos.length - 1]; if (u && u[1] === i - 1) u[1] = i; else tramos.push([i, i]); });
    if (tramos.length > 8) { const a = tocadas[0], b = tocadas[tocadas.length - 1]; h.getRange(a + 1, 1, b - a + 1, cab.length).setValues(v.slice(a, b + 1)); }
    else tramos.forEach(t => h.getRange(t[0] + 1, 1, t[1] - t[0] + 1, cab.length).setValues(v.slice(t[0], t[1] + 1)));
    if (filasNuevas.length) h.getRange(h.getLastRow() + 1, 1, filasNuevas.length, cab.length).setValues(filasNuevas);
    return { nuevos: nuevos, reactivados: reactivados, yaEstaban: yaEstaban };
  });
}

/* ---------- 📺 CANALES DE COCINA (compartidos con la app Conocimientos) ----------
 * No hay copia: Cooking lee y escribe directamente en la pestaña «Youtube» de la hoja «Conocimientos».
 * Se ven aquí los canales con tema «Cocina» (y los de cualquier tema cuyo nombre sea el cocinero de alguna receta).
 * Lo que añadas aquí entra en Conocimientos con tema «Cocina»; lo que añadas allí con ese tema sale aquí.
 */
const CONOC_ID = '1YlG-SelP2uIbV3OQvMuCNKKqzf-b8x0ya_pFAsdCaOc';
const CONOC_TAB = 'Youtube';
function hojaCanales_() {
  if (dbActivo_()) return dbHoja_('Youtube');   // 🗄️ Conocimientos ya está en Supabase (CanalesDB.gs)
  const h = SpreadsheetApp.openById(CONOC_ID).getSheetByName(CONOC_TAB);
  if (!h) throw new Error('No encuentro la pestaña «' + CONOC_TAB + '» en Conocimientos');
  return h;
}
function esCocina_(tema) { const t = nl_(tema); return t.indexOf('cocin') >= 0 || t.indexOf('receta') >= 0; }
/** Lista de canales de cocina: [{id, nombre, url, tema, estado, valoracion, favorito, notas, creado}] */
function leeCanales_(h) {
  const v = h.getDataRange().getValues(); if (v.length < 2) return [];
  const cab = v[0].map(String), vers = {};
  leer_('Recetas').forEach(r => { const x = nl_(r.version); if (x) vers[x] = 1; });
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const o = { _f: i + 1 }; cab.forEach((c, j) => { o[c] = txt_(v[i][j]); });
    if (!o.id && !o.nombre) continue;
    if (esCocina_(o.tema) || vers[nl_(o.nombre)]) out.push(o);
  }
  return out;
}
function limpiaCanales_(L) { return L.map(o => { const c = Object.assign({}, o); delete c._f; return c; }); }
function getCanales() { return limpiaCanales_(leeCanales_(hojaCanales_())); }
/** Crea o actualiza un canal (por id o, si no lo trae, por nombre). Devuelve la lista actualizada. */
function guardarCanal(c) {
  c = c || {};
  const nombre = String(c.nombre || '').trim(); if (!nombre && !c.id) throw new Error('Falta el nombre del canal');
  const l = dbLock_(); l.waitLock(20000);
  try {
    const h = hojaCanales_(), cab = h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0].map(String);
    const todos = h.getDataRange().getValues();
    let fila = -1;
    for (let i = 1; i < todos.length; i++) {
      const id = String(todos[i][cab.indexOf('id')] || ''), nom = String(todos[i][cab.indexOf('nombre')] || '');
      if ((c.id && id === String(c.id)) || (!c.id && nombre && nl_(nom) === nl_(nombre))) { fila = i + 1; break; }
    }
    const campos = ['nombre', 'url', 'estado', 'notas', 'valoracion', 'favorito'];
    if (fila > 0) {
      const row = todos[fila - 1].slice();
      campos.forEach(k => { const j = cab.indexOf(k); if (j >= 0 && c[k] !== undefined) row[j] = String(c[k]).trim(); });
      const jt = cab.indexOf('tema'); if (jt >= 0 && !String(row[jt] || '').trim()) row[jt] = 'Cocina';
      const jc = cab.indexOf('creado'); if (jc >= 0 && row[jc] instanceof Date) row[jc] = "'" + txt_(row[jc]);
      h.getRange(fila, 1, 1, cab.length).setValues([row]);
    } else {
      const o = { id: 'x' + Utilities.getUuid().replace(/-/g, '').slice(0, 9), nombre: nombre, url: String(c.url || '').trim(),
        tema: 'Cocina', estado: c.estado || 'Siguiendo', valoracion: c.valoracion || '', favorito: c.favorito || '',
        notas: String(c.notas || '').trim(), creado: "'" + hoy_() };
      h.appendRow(cab.map(k => o[k] !== undefined ? o[k] : ''));
    }
    if (dbActivo_()) dbFlush_(); else SpreadsheetApp.flush();
    return limpiaCanales_(leeCanales_(h));
  } finally { try { l.releaseLock(); } catch (e) {} }
}
/** Borra un canal (también desaparece de Conocimientos) */
function borrarCanal(id) {
  const l = dbLock_(); l.waitLock(20000);
  try {
    const h = hojaCanales_(), L = leeCanales_(h), x = L.find(o => String(o.id) === String(id));
    if (x) h.deleteRow(x._f);
    dbFlush_();
    return limpiaCanales_(leeCanales_(h));
  } finally { try { l.releaseLock(); } catch (e) {} }
}

/* ===================== Cambios para la web (sustituyen a las funciones de arriba) =====================
 *
 *  Cómo funciona (rápido, sin conexión y sin pisarse):
 *  1. Los datos viven en memoria y en una copia guardada en el dispositivo (IndexedDB «cooking»): la app abre al momento, también sin conexión.
 *  2. Cada operación se aplica AL INSTANTE en memoria y se apunta como «lote» (qué columnas han cambiado). La red va por detrás.
 *  3. «motor_» habla con Supabase de una en una: cooking_guardar (envía los lotes; cada uno se aplica una sola vez, aunque se corte la conexión)
 *     y cooking_sync (trae solo las tablas que han cambiado).
 *  4. Lo nuevo nace con un número PROVISIONAL de 16 cifras; el definitivo (R-234…) lo da la base de datos al guardar y se cambia en todas partes (renombra_).
 *     Así dos personas pueden crear recetas a la vez, o sin conexión, sin que les toque el mismo número.
 *  5. Tiempo real: lo que cambia otro entra solo. Lo que aún no se ha enviado se mantiene encima (encima_).
 *  6. Al volver de un corte se traen los datos frescos y lo pendiente se pone otra vez encima (rehaz_): solo las columnas que cambié yo.
 */

/* ---------- Los datos, en memoria ---------- */
function cocinaDB_() { return true; }
function dbActivo_() { return true; }
function hoja_(n) { if (!(n in HOJAS_)) HOJAS_[n] = dbHoja_(n); return HOJAS_[n]; }
function sello_() { return 'db'; }
function dbRecargar_() {}
function dbFlush_() {}                        // lo que ha cambiado lo saca saca_() al terminar cada operación
function dbCarga_(nombres) { nombres.forEach(function (n) { dbStore_(n); }); }
function dbStore_(nombre) {
  if (!DB_[nombre]) throw new Error(DB_DEF_[nombre] ? 'Los datos aún no han llegado' : 'No conozco la pestaña «' + nombre + '»');
  return DB_[nombre];
}
function dbLock_() { return { waitLock: function () {}, tryLock: function () { return true; }, hasLock: function () { return true; }, releaseLock: function () {} }; }
function conLock_(ms, fn) { return fn(); }
/* Todos los valores de una pestaña, de una vez (la primera fila es la cabecera) */
function vals_(n) {
  if (VAL_[n] === undefined) { var st = dbStore_(n); VAL_[n] = [st.cab.slice()].concat(st.rows.slice(0, dbUltima_(st)).map(function (f) { return f.slice(); })); }
  return VAL_[n];
}
var TOCO_ = {};                               // pestañas que toca la operación en marcha
function invalidaHoja_(n) { TOCO_[n] = 1; }

var ESCRIBE_ = ['Config', 'Recetas', 'Equipo', 'Ingredientes', 'Metodos', 'Pasos', 'Fotos', 'Notas', 'Trucos', 'Plan', 'Youtube'];   // las recetas, antes que lo que cuelga de ellas
var HIJOS_ = ['Ingredientes', 'Metodos', 'Pasos', 'Fotos', 'Notas'];
var HOJA_DE_ = {}; ESCRIBE_.forEach(function (n) { HOJA_DE_[DB_DEF_[n].tabla] = n; });

var VER_ = {};          // tabla → huella que dio Supabase (solo mientras lo que hay en memoria sea exactamente eso)
var PEND_ = [];         // lotes sin enviar (o enviados y aún sin respuesta), en orden
var RECIENTES_ = [];    // lotes recién guardados: { cambios, t } (por si llega tarde un aviso anterior a ellos)
var BORRA_ = [];        // lotes ya guardados que hay que quitar del dispositivo
var TOCADAS_ = {};      // tablas que hay que volver a guardar en el dispositivo
var UID_ = '';          // la cuenta que ha entrado

/* ---------- Números provisionales ---------- */
var PROV_ = 1e15, ALIAS_ = {};                // ALIAS_: provisional → definitivo
var LOTE_ = null;
function ultId_(n) {                          // «el último número usado»: aquí, uno provisional con hueco para 999 seguidos
  return PROV_ + Math.floor(Math.random() * 8e12) * 1000;
}
function hoy_() { return Utilities.formatDate(new Date(LOTE_ ? LOTE_.hora : Date.now()), 'Europe/Madrid', 'yyyy-MM-dd'); }
function real_(id) { return ALIAS_[id] || id; }
/* Cambia los números provisionales dentro de cualquier cosa (objetos, listas, textos como «3, 5») */
function cambiaTxt_(s, ids) { return s.replace(/\d{16}/g, function (m) { return ids[m] || m; }); }
function cambiaIds_(x, ids) { var s = JSON.stringify(x), t = cambiaTxt_(s, ids); return t === s ? x : JSON.parse(t); }
function renombra_(ids) {
  if (!ids || !Object.keys(ids).length) return;
  Object.assign(ALIAS_, ids);
  var es = function (v) { return typeof v === 'number' ? v >= PROV_ && ids[v] : typeof v === 'string' && /\d{16}/.test(v) && cambiaTxt_(v, ids) !== v; };
  ESCRIBE_.forEach(function (n) {
    var st = DB_[n]; if (!st || n === 'Youtube') return;
    for (var i = 0; i < st.rows.length; i++) {
      if (!st.rows[i].some(es)) continue;
      var antes = dbFilaABase_(n, st.cab, st.rows[i]), fila = st.rows[i].map(function (v) { return es(v) ? (typeof v === 'number' ? ids[v] : cambiaTxt_(v, ids)) : v; }), o = dbFilaABase_(n, st.cab, fila);
      var pk = DB_DEF_[n].pk, ka = String(antes[pk]), k = String(o[pk]);
      TOCADAS_[n] = 1; delete VER_[DB_DEF_[n].tabla]; delete st.orig[ka];
      if (ka !== k && busca_(st, pk, k) >= 0) { st.rows.splice(i, 1); st.ids.splice(i, 1); i--; continue; }   // la definitiva ya había llegado
      st.rows[i] = fila; st.orig[k] = JSON.stringify(o);
    }
  });
  var cambiados = [];
  PEND_.forEach(function (l) { var c = cambiaIds_(l.cambios, ids); if (c !== l.cambios) { l.cambios = c; cambiados.push(l); } });
  RECIENTES_.forEach(function (x) { x.cambios = cambiaIds_(x.cambios, ids); });
  if (cambiados.length) guardaPend_(cambiados);
  if (AVISOS_.ids) AVISOS_.ids(ids);
}

/* ---------- Qué ha cambiado: [{t, n:[filas nuevas]}, {t, k:[claves], v:{columnas}, a:{lo de antes}}, {t, b:[claves borradas]}] ----------
 * De las listas que se van alargando se manda también «a» (lo de antes): si ya no es eso, hay choque y se juntan las dos (mezcla_). */
var VIGILA_ = { Config: { valor: 1 }, Recetas: { enlaces: '\n', equipo: ', ' } };
var LISTAS_ = { grupos: ',', cocinas: ',', aparatos: ',', tipos_utensilio: ',', momentos: ',', plan_momentos: ',', personas: ',', iconos_grupos: '|' };
function saca_() {
  var cambios = [];
  ESCRIBE_.forEach(function (nombre) {
    var st = DB_[nombre]; if (!st || !TOCO_[nombre]) return;
    var def = DB_DEF_[nombre], pk = def.pk, ahora = {}, nuevas = [], grupos = {}, vig = VIGILA_[nombre] || {}, filas = [], ids = [], antes = cambios.length;
    st.rows.forEach(function (fila) {
      var o = dbFilaABase_(nombre, st.cab, fila); if (!o) return;
      var k = String(o[pk]); if (ahora[k] !== undefined) return;       // clave repetida: vale la primera
      // la copia en memoria queda como si se hubiera vuelto a leer de Supabase
      filas.push(st.cab.map(function (c) { return dbACelda_(o[c], dbTipo_(def, c)); })); ids.push(null);
      var ser = JSON.stringify(o), era = st.orig[k];
      ahora[k] = ser;
      if (era === undefined) nuevas.push(o);
      else if (era !== ser) {
        var e = JSON.parse(era), v = {}, a = {};
        st.cab.forEach(function (c) { if (e[c] !== o[c]) { v[c] = o[c]; if (vig[c]) a[c] = e[c]; } });
        var g = JSON.stringify([v, a]);
        (grupos[g] = grupos[g] || { t: def.tabla, k: [], v: v, a: a }).k.push(k);
      }
    });
    var borrar = Object.keys(st.orig).filter(function (k) { return ahora[k] === undefined; });
    if (nuevas.length) cambios.push({ t: def.tabla, n: nuevas });
    Object.keys(grupos).forEach(function (g) { cambios.push(grupos[g]); });
    if (borrar.length) cambios.push({ t: def.tabla, b: borrar });
    st.rows = filas; st.ids = ids; st.orig = ahora;
    if (cambios.length > antes) { delete VER_[def.tabla]; TOCADAS_[nombre] = 1; }
  });
  TOCO_ = {};
  return cambios;
}
/* Por si una operación falla a mitad: se deja todo como estaba */
function dbFoto_() { return ESCRIBE_.map(function (n) { var st = DB_[n]; return st && { n: n, rows: st.rows.map(function (r) { return r.slice(); }), ids: st.ids.slice() }; }); }
function dbVuelve_(f) { TOCO_ = {}; f.forEach(function (x) { if (x) { DB_[x.n].rows = x.rows; DB_[x.n].ids = x.ids; } }); }

function busca_(st, pk, k) { var c = st.cab.indexOf(pk); for (var i = 0; i < st.rows.length; i++) if (String(st.rows[i][c]).trim() === k) return i; return -1; }
function hay_(nombre, id) { return busca_(DB_[nombre], 'id', String(id)) >= 0; }
/* Pone una fila (objeto) en memoria. Devuelve false si ya estaba igual */
function ponFila_(nombre, row) {
  var st = DB_[nombre], def = DB_DEF_[nombre], pk = def.pk;
  var i = busca_(st, pk, String(row[pk] == null ? '' : row[pk]).trim()), prev = i >= 0 ? st.rows[i] : null;
  // ⚠️ El tiempo real no manda las columnas largas que no han cambiado (textos de más de ~2 KB): se conserva la que ya había
  var fila = st.cab.map(function (col, n) { return (prev && !(col in row)) ? prev[n] : dbACelda_(row[col], dbTipo_(def, col)); });
  var o = dbFilaABase_(nombre, st.cab, fila); if (!o) return false;
  var k = String(o[pk]), ser = JSON.stringify(o);
  if (st.orig[k] === ser) return false;
  if (i >= 0) st.rows[i] = fila; else { st.rows.push(fila); st.ids.push(null); }
  st.orig[k] = ser; TOCADAS_[nombre] = 1;
  return true;
}
function quitaFila_(nombre, k) {
  var st = DB_[nombre], i = busca_(st, DB_DEF_[nombre].pk, k);
  if (i < 0) return false;
  st.rows.splice(i, 1); st.ids.splice(i, 1); delete st.orig[k]; TOCADAS_[nombre] = 1;
  return true;
}
/* Pone en memoria los cambios de un lote ya calculado (al abrir la app con cosas sin enviar) */
function ponCambios_(cambios) {
  cambios.forEach(function (c) {
    var nombre = HOJA_DE_[c.t]; if (!nombre) return;
    var pk = DB_DEF_[nombre].pk;
    if (c.n) c.n.forEach(function (r) { ponFila_(nombre, r); });
    else if (c.v) c.k.forEach(function (k) { if (busca_(DB_[nombre], pk, k) >= 0) { var r = Object.assign({}, c.v); r[pk] = k; ponFila_(nombre, r); } });
    else if (c.b) c.b.forEach(function (k) { quitaFila_(nombre, k); });
  });
}

/* ---------- Lo pendiente, otra vez encima de datos frescos ---------- */
/* Una lista que hemos cambiado dos a la vez: lo que hay ahora, menos lo que yo quité, más lo que yo añadí */
function mezcla_(viejo, mio, suyo, sep) {
  var L = function (s) { return String(s == null ? '' : s).split(sep.trim() || sep).map(function (x) { return x.trim(); }).filter(Boolean); };
  var v = L(viejo), m = L(mio), s = L(suyo).filter(function (x) { return m.indexOf(x) >= 0 || v.indexOf(x) < 0; });
  var mas = m.filter(function (x) { return v.indexOf(x) < 0 && s.indexOf(x) < 0; });
  if (s[s.length - 1] === 'Otra') s.splice.apply(s, [s.length - 1, 0].concat(mas)); else s = s.concat(mas);
  return s.join(sep);
}
function rehaz_(lote) {
  var fuera = lote.cambios.filter(function (c) { return !HOJA_DE_[c.t]; }), perdida = false;
  TOCO_ = {};
  lote.cambios.forEach(function (c) {
    var nombre = HOJA_DE_[c.t]; if (!nombre) return;
    var st = DB_[nombre], def = DB_DEF_[nombre], pk = def.pk, col = function (x) { return st.cab.indexOf(x); }, celda = function (x, v) { return dbACelda_(v, dbTipo_(def, x)); };
    TOCO_[nombre] = 1;
    if (c.n) c.n.forEach(function (r) {
      if (HIJOS_.indexOf(nombre) >= 0 && !hay_('Recetas', r.receta_id)) { perdida = true; return; }              // la receta ya no está
      if (nombre === 'Notas' && r.tipo === 'favorita' && st.rows.some(function (f) { return f[col('tipo')] === 'favorita' && f[col('persona')] === r.persona && String(f[col('receta_id')]) === String(r.receta_id); })) return;
      var i = busca_(st, pk, String(r[pk]));
      if (nombre === 'Youtube' && i < 0) i = st.rows.findIndex(function (f) { return nl_(f[col('nombre')]) === nl_(r.nombre); });      // el mismo canal, añadido por otro
      if (i < 0) { st.rows.push(st.cab.map(function (x) { return celda(x, r[x]); })); st.ids.push(null); }
      else st.cab.forEach(function (x, j) { if (x !== pk && r[x] !== null && r[x] !== undefined && r[x] !== '') st.rows[i][j] = celda(x, r[x]); });
    });
    else if (c.v) c.k.forEach(function (k) {
      var i = busca_(st, pk, k); if (i < 0) { if (nombre === 'Recetas') perdida = true; return; }
      Object.keys(c.v).forEach(function (x) {
        var j = col(x), v = c.v[x], sep = nombre === 'Config' ? LISTAS_[k] : (VIGILA_[nombre] || {})[x], hoy = dbABase_(st.rows[i][j], dbTipo_(def, x));
        if (sep && c.a && x in c.a && String(hoy == null ? '' : hoy) !== String(c.a[x] == null ? '' : c.a[x])) v = mezcla_(c.a[x], v, hoy, sep);
        st.rows[i][j] = celda(x, v);
      });
    });
    else if (c.b) c.b.forEach(function (k) {
      var i = busca_(st, pk, k); if (i >= 0) { st.rows.splice(i, 1); st.ids.splice(i, 1); }
      if (nombre === 'Recetas') HIJOS_.forEach(function (h) {                                                     // y lo que otro le haya añadido mientras tanto
        var sh = DB_[h], r = sh.cab.indexOf('receta_id'); TOCO_[h] = 1;
        for (var q = sh.rows.length - 1; q >= 0; q--) if (String(sh.rows[q][r]) === k) { sh.rows.splice(q, 1); sh.ids.splice(q, 1); }
      });
    });
  });
  lote.cambios = fuera.concat(saca_());
  return perdida && !lote.cambios.length;
}

/* ---------- Los datos para la página: todo, o solo las pestañas que se piden ---------- */
function datosPara_(nombres) {
  VAL_ = {};
  var L = nombres || ESCRIBE_, d = {};
  L.forEach(function (n) { if (n === 'Config') d.config = getConfig_(); else if (n !== 'Youtube') d[n.toLowerCase()] = leer_(n); });
  if (L.indexOf('Youtube') >= 0 || L.indexOf('Recetas') >= 0) d.canales = getCanales();
  return d;
}
function huella_(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + s.length.toString(36); }
function getAllJson(ver) {
  VAL_ = {};
  var json = JSON.stringify(datos_()), id = huella_(json);
  return (ver && ver === id) ? '{"ver":"' + id + '","igual":1}' : '{"ver":"' + id + '","d":' + json + '}';
}
function urlApp() { return CONF.appUrl; }

/* ---------- 📷 Fotos: las nuevas van al cajón público «cooking-fotos» de Supabase (hace falta conexión) ---------- */
var BUCKET_ = 'cooking-fotos';
function bytes_(base64) {
  var bin = atob(String(base64 || '')), n = bin.length, u8 = new Uint8Array(n);
  for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
function hacenFaltaRed_() { if (SIN_RED_ || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw new Error('📴 Sin conexión: la foto se podrá subir cuando vuelva'); }
/* Sube la foto y devuelve {id: 'sb:ruta', url} (lo mismo que devolvía subirArchivo_ con Drive) */
function subeFoto_(carpeta, base64, mime) {
  hacenFaltaRed_();
  mime = mime || 'image/jpeg';
  var ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
  var ruta = carpeta + '/' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7) + '.' + ext;
  return SB.storage.from(BUCKET_).upload(ruta, new Blob([bytes_(base64)], { type: mime }), { contentType: mime, upsert: false, cacheControl: '31536000' }).then(function (r) {
    if (r && r.error) throw new Error('No se ha podido subir la foto: ' + r.error.message);
    return { id: 'sb:' + ruta, url: SB.storage.from(BUCKET_).getPublicUrl(ruta).data.publicUrl };
  });
}
/* Foto desde un enlace (imagen, vídeo de YouTube o página web): la trae la función «conocimientos» de Supabase */
function fotoDeEnlace_(url) {
  hacenFaltaRed_();
  url = String(url || '').trim(); if (!/^https?:/i.test(url)) url = 'https://' + url;
  return SB.functions.invoke('conocimientos', { body: { accion: 'imagen', url: url } }).then(function (r) {
    if (r.error) {
      var ctx = r.error.context;
      if (ctx && typeof ctx.json === 'function') return ctx.json().then(function (j) { throw new Error((j && j.error) || r.error.message); }, function () { throw new Error(r.error.message); });
      throw new Error(r.error.message || String(r.error));
    }
    if (r.data && r.data.error) throw new Error(r.data.error);
    return { id: '', url: r.data.resultado };
  });
}
function subirArchivo_(a) { return a; }      // en la web la foto ya está subida cuando llega aquí
function subirFoto(recetaId, base64, mime, tipo, pie, pasoId) {
  return subeFoto_('recetas/' + real_(recetaId), base64, mime).then(function (a) { return hace_('guardarBlob_', [recetaId, a, tipo, pie, pasoId]); });
}
function fotoDesdeEnlace(recetaId, url, tipo, pie, pasoId) {
  return fotoDeEnlace_(url).then(function (a) { return hace_('guardarBlob_', [recetaId, a, tipo || 'principal', pie || '', pasoId || '']); });
}
function subirFotoEquipo(id, base64, mime) {
  return subeFoto_('cocina/' + real_(id), base64, mime).then(function (a) { return hace_('guardarFotoEquipo_', [id, a]); });
}
function fotoEquipoDesdeEnlace(id, url) { return fotoDeEnlace_(url).then(function (a) { return hace_('guardarFotoEquipo_', [id, a]); }); }

/* ---------- 🛒 Lista de la compra: lo hace la base de datos (cooking_a_la_compra), con la lista fresca ----------
 * Se apunta como un cambio más, así que también vale sin conexión: se añadirá al volver. */
var ESPERAN_ = {};      // lote → { ok, ko } de quien espera el recuento
function enviarALista(items, receta, persona) {
  var lote = { hora: Date.now(), fn: 'enviarALista', uid: UID_, cambios: [{ t: 'compra', items: items, receta: receta, persona: persona || '', hora: String(Date.now()) }] };
  apunta_(lote);
  if (SIN_RED_ || !CONECTADA_) return Promise.resolve({ espera: true });
  return new Promise(function (ok, ko) {
    var t = setTimeout(function () { delete ESPERAN_[lote.id]; ok({ espera: true }); }, 4000);
    ESPERAN_[lote.id] = { ok: function (r) { clearTimeout(t); ok(r || { espera: true }); }, ko: function (e) { clearTimeout(t); ko(e); } };
  });
}
function contesta_(id, que, x) { var e = ESPERAN_[id]; if (e) { delete ESPERAN_[id]; e[que](x); } }

/* ---------- La copia en el dispositivo (IndexedDB) ---------- */
var IDB_ = null;
function idb_() {
  if (IDB_) return IDB_;
  IDB_ = new Promise(function (ok) {
    if (typeof indexedDB === 'undefined') return ok(null);
    try {
      var r = indexedDB.open('pruebacook', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('tablas'); r.result.createObjectStore('pend'); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = r.onblocked = function () { ok(null); };      // sin copia: la app funciona igual, pero solo con conexión
    } catch (e) { ok(null); }
  });
  return IDB_;
}
function transaccion_(almacenes, modo, f) {
  return idb_().then(function (db) {
    if (!db) return null;
    return new Promise(function (ok) {
      try {
        var tx = db.transaction(almacenes, modo), sal = f(tx);
        tx.oncomplete = function () { ok(sal || true); };
        tx.onerror = tx.onabort = function () { ok(null); };
      } catch (e) { ok(null); }
    });
  });
}
function guardaPend_(lotes) {
  return transaccion_(['pend'], 'readwrite', function (tx) { lotes.forEach(function (l) { tx.objectStore('pend').put(l, l.id); }); });
}
var COPIA_T_ = null;
function guardaCopia_() { if (!COPIA_T_) COPIA_T_ = setTimeout(guardaCopiaYa_, 300); }
function guardaCopiaYa_() {
  clearTimeout(COPIA_T_); COPIA_T_ = null;
  var tablas = Object.keys(TOCADAS_), fuera = BORRA_; TOCADAS_ = {}; BORRA_ = [];
  if (!UID_ || (!tablas.length && !fuera.length)) return Promise.resolve();
  // las tablas y los lotes ya guardados, a la vez: nunca se quita un lote sin que la copia ya lo lleve dentro
  return transaccion_(['tablas', 'pend'], 'readwrite', function (tx) {
    tablas.forEach(function (n) { var st = DB_[n]; if (st) tx.objectStore('tablas').put({ uid: UID_, cab: st.cab, rows: st.rows, ver: VER_[DB_DEF_[n].tabla] || '' }, n); });
    fuera.forEach(function (id) { tx.objectStore('pend').delete(id); });
  });
}
/* Abre con lo guardado en el dispositivo. Devuelve true si estaba todo */
function abreCopia_(uid) {
  UID_ = uid;
  var T = {}, L = null;
  return transaccion_(['tablas', 'pend'], 'readonly', function (tx) {
    ESCRIBE_.forEach(function (n) { tx.objectStore('tablas').get(n).onsuccess = function (e) { T[n] = e.target.result; }; });
    tx.objectStore('pend').getAll().onsuccess = function (e) { L = e.target.result; };
  }).then(function (bien) {
    if (!bien) return false;
    var hay = PEND_.map(function (l) { return l.id; });
    PEND_ = (L || []).filter(function (l) { return l.uid === uid && hay.indexOf(l.id) < 0; }).concat(PEND_)
      .sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    var completa = ESCRIBE_.every(function (n) { return T[n] && T[n].uid === uid && JSON.stringify(T[n].cab) === JSON.stringify(dbCab_(n)); });
    if (!completa || CARGADA_) return CARGADA_;
    ESCRIBE_.forEach(function (n) {
      var st = { cab: T[n].cab, rows: T[n].rows, ids: T[n].rows.map(function () { return null; }), orig: {} }, pk = DB_DEF_[n].pk;
      st.rows.forEach(function (f) { var o = dbFilaABase_(n, st.cab, f); if (o) st.orig[String(o[pk])] = JSON.stringify(o); });
      DB_[n] = st; if (T[n].ver) VER_[DB_DEF_[n].tabla] = T[n].ver;
    });
    PEND_.forEach(function (l) { ponCambios_(l.cambios); l.cambios.forEach(function (c) { delete VER_[c.t]; }); });
    CARGADA_ = true;
    return true;
  });
}
function olvida_() {
  DB_ = {}; VER_ = {}; TOCADAS_ = {}; PEND_ = []; CARGADA_ = CONECTADA_ = false; UID_ = '';     // lo pendiente se queda guardado: se enviará si vuelve a entrar la misma cuenta
  if (CANAL_) { CANAL_N_++; try { SB.removeChannel(CANAL_); } catch (e) {} CANAL_ = null; }
  return transaccion_(['tablas'], 'readwrite', function (tx) { tx.objectStore('tablas').clear(); });
}

/* ---------- Hablar con Supabase ---------- */
function errRed_(txt) { var e = new Error(txt); e.red = true; return e; }     // fallo pasajero: se guarda y se reintenta
function conTope_(p, ms, txt) { return new Promise(function (ok, ko) { var t = setTimeout(function () { ko(errRed_(txt)); }, ms); p.then(function (x) { clearTimeout(t); ok(x); }, function (e) { clearTimeout(t); ko(e); }); }); }
function token_() {
  return conTope_(SB.auth.getSession(), 12000, 'La conexión no responde').then(function (r) {
    var s = r && r.data && r.data.session;
    if (!s) throw errRed_('Sin sesión');
    return s.access_token;
  }, function (e) { throw errRed_(e && e.message); });
}
function rpc_(fn, cuerpo, repetida) {
  return token_().then(function (tk) {
    var txt = JSON.stringify(cuerpo), ctl = typeof AbortController === 'undefined' ? null : new AbortController();
    var o = { method: 'POST', headers: { apikey: CONF.key, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: txt };
    if (ctl) o.signal = ctl.signal;
    if (fn === 'cooking_guardar' && txt.length < 15000) o.keepalive = true;      // termina de enviarse aunque se cierre la app
    var p = fetch(CONF.url + '/rest/v1/rpc/' + fn, o).then(function (r) { return r.text().then(function (t) { return { s: r.status, t: t }; }); });
    return conTope_(p, 15000, 'La conexión no responde').catch(function (e) { if (ctl) try { ctl.abort(); } catch (x) {} throw errRed_(e && e.message); });
  }).then(function (r) {
    if (r.s < 300) return JSON.parse(r.t || 'null');
    if (r.s === 401 && !repetida) return SB.auth.refreshSession().catch(function () {}).then(function () { return rpc_(fn, cuerpo, true); });
    var e = new Error('Base de datos ' + r.s + ': ' + r.t.slice(0, 300));
    e.choque = r.s === 409 && /choque/.test(r.t);
    e.red = r.s === 401 || r.s === 404 || r.s === 408 || r.s === 429 || r.s >= 500;
    throw e;
  });
}

var CARGADA_ = false, CONECTADA_ = false, OCUPADO_ = false, SINC_ = false, SOLO_ = false, TAPADO_ = false, SIN_RED_ = false, FALLOS_ = 0, REINTENTO_T_ = null;
var DURANTE_ = null;    // avisos de tiempo real que llegan mientras se baja la foto de los datos
var AGUARDA_ = null;    // avisos que llegan mientras se guarda algo nuevo (aún no sé qué número definitivo le ha tocado)
var SNAP_T_ = 0;        // de cuándo es la última foto

function motor_() {
  if (OCUPADO_ || !CONECTADA_) return;
  if (!SINC_ && !PEND_.length) return avisaEstado_();
  OCUPADO_ = true; clearTimeout(REINTENTO_T_); avisaEstado_();
  (SINC_ || !CARGADA_ ? sincroniza_() : envia_()).then(function () {
    OCUPADO_ = false; SIN_RED_ = false; FALLOS_ = 0; motor_();
  }, function (e) {
    OCUPADO_ = false; DURANTE_ = null;
    if (e && e.sinAcceso) { CONECTADA_ = false; if (AVISOS_.sinAcceso) AVISOS_.sinAcceso(); return; }
    if (!e || !e.red) console.error(e);
    SIN_RED_ = true; SINC_ = true;            // al volver, primero lo fresco y encima lo pendiente
    Object.keys(ESPERAN_).forEach(function (id) { contesta_(id, 'ok', null); });
    REINTENTO_T_ = setTimeout(motor_, [1500, 3000, 6000, 12000][Math.min(FALLOS_++, 3)]);
    avisaEstado_();
  });
}
function sincroniza_() {
  SINC_ = false; DURANTE_ = [];
  return rpc_('cooking_sync', { p_ver: VER_, p_lotes: PEND_.map(function (l) { return l.id; }) }).then(function (r) {
    if (!r || !r.familia) { var e = new Error('Sin acceso'); e.sinAcceso = true; throw e; }
    var evs = DURANTE_, hechos = {}, cambiadas = []; DURANTE_ = null;
    // si mientras tanto se ha tocado algo de una tabla que no viene, se pide otra vez (ya la pedirá entera)
    if (CARGADA_ && PEND_.some(function (l) { return l.cambios.some(function (c) { return HOJA_DE_[c.t] && !r.datos[c.t]; }); })) { SINC_ = true; return; }
    r.lotes.forEach(function (id) { hechos[id] = 1; });
    if (CARGADA_) renombra_(r.ids);
    Object.keys(r.datos).forEach(function (t) {
      var n = HOJA_DE_[t]; dbMeter_(n, r.datos[t]); VER_[t] = r.ver[t]; TOCADAS_[n] = 1; cambiadas.push(n);
    });
    CARGADA_ = true; RECIENTES_ = []; SNAP_T_ = Date.parse(r.hora) || 0; FAMILIA_ = r.familia;
    // lo pendiente, otra vez encima de los datos frescos
    var quedan = [], perdidas = 0;
    PEND_.forEach(function (l) {
      if (hechos[l.id]) { BORRA_.push(l.id); contesta_(l.id, 'ok', null); borraArchivos_(l); return; }
      if (rehaz_(l)) perdidas++;
      if (l.cambios.length) quedan.push(l); else BORRA_.push(l.id);
    });
    PEND_ = quedan;
    if (quedan.length) guardaPend_(quedan);
    evs.forEach(function (x) { aplicarCambio_(x[0], x[1]); });
    guardaCopia_();
    cambiadas.forEach(cambiado_);
    if (AVISOS_.lista) { var f = AVISOS_.lista; AVISOS_.lista = null; f(FAMILIA_); }
    if (perdidas && AVISOS_.perdida) AVISOS_.perdida(perdidas);
  });
}
function envia_() {
  var L = PEND_.slice(0, SOLO_ ? 1 : 60);
  var quita = function () { PEND_ = PEND_.filter(function (l) { return L.indexOf(l) < 0; }); L.forEach(function (l) { BORRA_.push(l.id); }); guardaCopia_(); };
  if (L.some(function (l) { return l.cambios.some(function (c) { return c.n; }); })) AGUARDA_ = [];
  var suelta = function () { var evs = AGUARDA_; AGUARDA_ = null; (evs || []).forEach(function (x) { alLlegar_(x[0], x[1]); }); };
  return rpc_('cooking_guardar', { p_lotes: L.map(function (l) { return { id: l.id, c: (l.choques || 0) < 5 ? l.cambios : l.cambios.map(function (c) { c = Object.assign({}, c); delete c.a; return c; }) }; }) }).then(function (r) {
    var t = Date.parse(r.hora) || Date.now();
    RECIENTES_ = RECIENTES_.filter(function (x) { return x.t > t - 60000; });
    L.forEach(function (l) { RECIENTES_.push({ cambios: l.cambios, t: t }); });
    quita(); renombra_(r.ids); suelta();
    L.forEach(function (l) { contesta_(l.id, 'ok', (r.res || {})[l.id]); borraArchivos_(l); });
    if (!PEND_.length) SOLO_ = false;
    if (TAPADO_) { TAPADO_ = false; SINC_ = true; }
  }, function (e) {
    suelta();
    if (e.red) throw e;
    var harto = L.length === 1 && (L[0].choques || 0) > 8;
    if (e.choque && !harto) { L.forEach(function (l) { l.choques = (l.choques || 0) + 1; }); if (L[0].choques > 3) SOLO_ = true; SINC_ = true; return; }   // otro ha tocado lo mismo a la vez: lo fresco y encima lo mío
    if (L.length > 1) { SOLO_ = true; return; }         // la base de datos rechaza algo: se envían de uno en uno
    quita(); VER_ = {}; SINC_ = true;                   // el rechazado no se guarda: se vuelve a lo que hay en Supabase
    contesta_(L[0].id, 'ko', e);
    if (AVISOS_.fallo) AVISOS_.fallo(e);
  });
}
function borraArchivos_(l) { if (l.arch && l.arch.length) SB.storage.from(BUCKET_).remove(l.arch).then(function () {}, function () {}); }
function pideSync_() { SINC_ = true; motor_(); }

function estado_() { return { pendientes: PEND_.length, sinRed: SIN_RED_, vivo: VIVO_ }; }
function avisaEstado_() { if (AVISOS_.estado) AVISOS_.estado(estado_()); }

/* ---------- Las funciones que llama la página (las mismas que usaba con Apps Script) ---------- */
var LEEN_ = ['getAllJson', 'urlApp', 'getCanales'], DE_RED_ = ['subirFoto', 'fotoDesdeEnlace', 'subirFotoEquipo', 'fotoEquipoDesdeEnlace', 'enviarALista'];
var CAMBIAN_ = ['guardarCanal', 'borrarCanal', 'guardarReceta', 'borrarReceta', 'guardarNota', 'borrarNota', 'setFavoritas', 'guardarPlan', 'borrarPlan',
  'guardarEquipo', 'borrarEquipo', 'guardarTruco', 'borrarTruco', 'setConfig', 'borrarFotoGaleria'];
var POR_DENTRO_ = ['guardarBlob_', 'guardarFotoEquipo_'];
var API_ = {};
LEEN_.concat(DE_RED_, CAMBIAN_, POR_DENTRO_).forEach(function (fn) { API_[fn] = eval(fn); });

/* Si lo que se quiere cambiar lo acaba de borrar otra persona, no se crea una ficha a medias */
function repasa_(fn, a) {
  if (fn === 'guardarReceta' && a[0].id && !hay_('Recetas', a[0].id)) {
    if (!String(a[0].nombre || '').trim()) throw new Error('Esa receta ya no está: la ha borrado otra persona');
    [a[1], a[2], a[3]].forEach(function (L) { (L || []).forEach(function (x) { delete x.id; }); });          // guardada entera desde el editor: vuelve como nueva
  }
  if (fn === 'guardarNota' && !(a[0].id && hay_('Notas', a[0].id)) && !hay_('Recetas', a[0].receta_id)) throw new Error('Eso ya no está: lo ha borrado otra persona');
  if ((fn === 'setFavoritas' || (fn === 'guardarBlob_' && a[2] !== 'paso')) && !hay_('Recetas', a[0])) throw new Error('Esa receta ya no está: la ha borrado otra persona');
  if (fn === 'guardarPlan') {
    var L = Array.isArray(a[0]) ? a[0] : [a[0]];
    L = L.filter(function (o) { return !o.id || hay_('Plan', o.id) || o.receta_id || String(o.texto || '').trim(); });
    if (!L.length) throw new Error('Ese plato ya no está en el plan'); a[0] = L;
  }
}
var LOTE_N_ = 0;
function idLote_(hora) { return hora.toString(36) + ('000' + (LOTE_N_++ % 46656).toString(36)).slice(-3) + '-' + Math.random().toString(36).slice(2, 8); }
function apunta_(lote) { lote.id = idLote_(lote.hora); PEND_.push(lote); guardaPend_([lote]); guardaCopia_(); motor_(); }
/* Hace una operación en memoria al instante y apunta lo que ha cambiado, para enviarlo por detrás */
function hace_(fn, args) {
  var lote = { hora: Date.now(), fn: fn, uid: UID_, cambios: [] }, previo = dbFoto_(), r;
  args = cambiaIds_(JSON.parse(JSON.stringify(args)), ALIAS_);
  LOTE_ = lote; VAL_ = {}; TOCO_ = {}; TRABAJOS_ = [];
  try { repasa_(fn, args); r = API_[fn].apply(null, args); lote.cambios = saca_(); }
  catch (e) { dbVuelve_(previo); throw e; }
  finally { LOTE_ = null; VAL_ = {}; }
  if (TRABAJOS_.length) lote.arch = TRABAJOS_; TRABAJOS_ = [];
  if (lote.cambios.length) apunta_(lote);
  return r;
}
function llamar_(fn, args) {
  if (!API_[fn] || POR_DENTRO_.indexOf(fn) >= 0) throw new Error('La web no sabe hacer «' + fn + '»');
  if (CAMBIAN_.indexOf(fn) >= 0) return hace_(fn, args);
  VAL_ = {};
  return API_[fn].apply(null, args);
}

/* ---------- Tiempo real: lo que guarda otro de casa (o Claude) entra solo ---------- */
/* Lo mío que aún no se ha guardado (o se guardó después de este aviso) se queda encima. null = lo he borrado yo */
function encima_(t, k, row, commit) {
  var L = RECIENTES_.filter(function (x) { return x.t > commit; }).concat(PEND_), o = row, pk = DB_DEF_[HOJA_DE_[t]].pk;
  for (var i = 0; i < L.length; i++) for (var j = 0; j < L[i].cambios.length; j++) {
    var c = L[i].cambios[j], v = null;
    if (c.t !== t) continue;
    if (c.b) { if (c.b.indexOf(k) >= 0) return null; }
    else if (c.v) { if (c.k.indexOf(k) >= 0) v = c.v; }
    else if (c.n) v = c.n.filter(function (x) { return String(x[pk]) === k; })[0];
    if (v) {
      if (L[i].id && Object.keys(v).some(function (x) { return x in row && String(row[x] == null ? '' : row[x]) !== String(v[x] == null ? '' : v[x]); })) TAPADO_ = true;
      o = Object.assign({}, o, v);
    }
  }
  return o;
}
function aplicarCambio_(tabla, ev) {
  var nombre = HOJA_DE_[tabla]; if (!nombre || !DB_[nombre]) return false;
  var pk = DB_DEF_[nombre].pk, commit = Date.parse(ev.commit_timestamp || '') || Infinity;
  if (commit < SNAP_T_ - 500) return false;              // ya venía en la última foto
  delete VER_[tabla];
  if (ev.eventType === 'DELETE') return quitaFila_(nombre, String((ev.old || {})[pk]));
  var row = ev.new || {}, k = String(row[pk] == null ? '' : row[pk]).trim();
  row = encima_(tabla, k, row, commit);
  return row ? ponFila_(nombre, row) : false;
}
var CAMBIO_T_ = null, CAMBIOS_ = {};
function cambiado_(nombre) {
  CAMBIOS_[nombre] = 1;
  if (!CAMBIO_T_) CAMBIO_T_ = setTimeout(function () { var c = CAMBIOS_; CAMBIO_T_ = null; CAMBIOS_ = {}; if (AVISOS_.cambio) AVISOS_.cambio(Object.keys(c)); }, 30);   // varios avisos seguidos: se pinta una vez
}
function alLlegar_(t, ev) {
  if (AGUARDA_) { AGUARDA_.push([t, ev]); return; }
  if (DURANTE_) DURANTE_.push([t, ev]);
  if (aplicarCambio_(t, ev)) { cambiado_(HOJA_DE_[t]); guardaCopia_(); }
}
var CANAL_ = null, CANAL_N_ = 0, VIVO_ = false;
function escuchar_() {
  var viejo = CANAL_, n = ++CANAL_N_; VIVO_ = false;
  if (viejo) try { SB.removeChannel(viejo); } catch (e) {}
  var canal = CANAL_ = SB.channel('cooking-' + n + '-' + Math.random().toString(36).slice(2, 7));
  Object.keys(HOJA_DE_).forEach(function (t) {
    canal.on('postgres_changes', { event: '*', schema: 'public', table: t }, function (ev) { if (n === CANAL_N_) alLlegar_(t, ev); });
  });
  // «system» avisa de cuándo empiezan de verdad a llegar los cambios: entonces se pide lo que haya podido escaparse
  canal.on('system', {}, function (m) { if (n === CANAL_N_ && m && m.extension === 'postgres_changes' && m.status === 'ok') { VIVO_ = true; pideSync_(); } });
  canal.subscribe(function (estado) {
    if (n !== CANAL_N_) return;
    if (estado === 'SUBSCRIBED') setTimeout(function () { if (n === CANAL_N_ && !VIVO_) { VIVO_ = true; pideSync_(); } }, 3000);
    else { VIVO_ = false; avisaEstado_(); }
  });
}
/* Red de seguridad: cada minuto se comprueba que no falte nada (o cada 8 s si el tiempo real está caído) */
function vigila_() {
  var ult = Date.now();
  setInterval(function () {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (Date.now() - ult < (VIVO_ ? 60000 : 8000)) return;
    ult = Date.now(); if (!SIN_RED_) pideSync_();
  }, 4000);
}

var AVISOS_ = {}, FAMILIA_ = '';
return {
  /* avisos: { cambio(pestañas), ids(provisional→definitivo), estado(e), fallo(error), perdida(n), lista(familia), sinAcceso() } */
  iniciar: function (conf, sb, avisos) { Object.assign(CONF, conf); SB = sb; AVISOS_ = avisos || {}; },
  abrirCopia: abreCopia_,
  conectar: function (uid) { UID_ = uid; if (CONECTADA_) return; CONECTADA_ = true; pideSync_(); escuchar_(); vigila_(); },
  /* la app vuelve a la pantalla o vuelve la conexión: lo fresco ya, y el tiempo real de nuevo si ha podido morir */
  volver: function (msFuera) { if (!CONECTADA_) return; FALLOS_ = 0; if (msFuera > 20000 || !VIVO_) escuchar_(); pideSync_(); },
  llamar: function (fn, args) { try { return Promise.resolve(llamar_(fn, args || [])); } catch (e) { return Promise.reject(e); } },
  datos: datosPara_, real: real_, estado: estado_, olvidar: olvida_, guardaYa: guardaCopiaYa_,
  _prueba: { aplicarCambio: aplicarCambio_, DB: function () { return DB_; }, PEND: function () { return PEND_; }, sync: pideSync_, red: function (b) { SIN_RED_ = !b; } }
};
})();

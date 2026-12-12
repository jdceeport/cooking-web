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
var SALIDA_ = [];              // peticiones a Supabase pendientes de enviar (las prepara dbFlush_)
var RAW_ = {};                 // filas recién descargadas de Supabase, aún sin convertir
var VIEJO_ = false;            // hay que volver a descargar todo antes de la próxima operación
var AL_CAMBIAR_ = null;        // la página quiere saber cuándo llega algo de fuera (otro de casa, Claude…)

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
function siguienteId_(n) { return leer_(n).reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1; }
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
  let id = resto.concat(nuevos).reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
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
    if (!x) { r.id = F.reduce((m, y) => Math.max(m, Number(y.o.id) || 0), 0) + 1; r.creado = hoy_(); }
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
    anadir_('Fotos', [{ id: fs.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1, receta_id: recetaId, url: a.url, file_id: a.id, pie: pie || '',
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
      n.id = ns.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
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
    let id = ns.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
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
    let id = L.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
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
    else { o.id = L.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1; anadir_('Equipo', [o]); }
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
    else { t.id = ts.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1; t.fecha = hoy_(); anadir_('Trucos', [t]); }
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

/* ===================== Cambios para la web (sustituyen a las funciones de arriba) ===================== */

/* ---------- Siempre Supabase: las recetas y también los canales de Conocimientos ---------- */
function cocinaDB_() { return true; }
function dbActivo_() { return true; }
function hoja_(n) { if (!(n in HOJAS_)) HOJAS_[n] = dbHoja_(n); return HOJAS_[n]; }
function sello_() { return 'db'; }

/* ---------- Base de datos: copia en memoria que se guarda en Supabase ---------- */
function dbRecargar_() {}                     // la copia en memoria se mantiene al día sola (tiempo real)
function dbCarga_(nombres) { nombres.forEach(function (n) { dbStore_(n); }); }
function dbStore_(nombre) {
  if (!DB_[nombre]) {
    var def = DB_DEF_[nombre];
    if (!def) throw new Error('No conozco la pestaña «' + nombre + '»');
    if (RAW_[nombre]) { dbMeter_(nombre, RAW_[nombre]); delete RAW_[nombre]; }
    else throw new Error('FALTA:' + nombre);
  }
  return DB_[nombre];
}
/* Prepara (sin enviar todavía) lo que ha cambiado: filas nuevas o cambiadas y filas borradas */
function dbFlush_() {
  Object.keys(DB_).forEach(function (nombre) {
    var st = DB_[nombre], def = DB_DEF_[nombre];
    if (!st || !def.tabla) return;
    var pk = def.pk, ahora = {}, upserts = [], vistos = {};
    st.rows.forEach(function (fila, i) {
      var o = dbFilaABase_(nombre, st.cab, fila);
      if (!o) return;
      // la copia en memoria queda como si se hubiera vuelto a leer de Supabase («2» escrito como texto → 2, como en la hoja)
      st.rows[i] = st.cab.map(function (c) { return dbACelda_(o[c], dbTipo_(def, c)); });
      var k = String(o[pk]);
      if (vistos[k]) return;                  // clave repetida: vale la primera (como hace la app)
      vistos[k] = 1;
      var ser = JSON.stringify(o);
      ahora[k] = ser;
      if (st.orig[k] !== ser) upserts.push(o);
    });
    var borrar = Object.keys(st.orig).filter(function (k) { return ahora[k] === undefined; });
    if (upserts.length) SALIDA_.push({ tabla: def.tabla, tipo: 'upsert', pk: pk, filas: upserts });
    if (borrar.length) SALIDA_.push({ tabla: def.tabla, tipo: 'borrar', pk: pk, claves: borrar, texto: !def.tipos[pk] });
    st.orig = ahora;
  });
}
/* Bloqueo: en la web las operaciones ya van en fila, una detrás de otra. Cada operación lee la copia en memoria fresca. */
function dbLock_() { return { waitLock: function () {}, tryLock: function () { return true; }, hasLock: function () { return true; }, releaseLock: function () {} }; }
function conLock_(ms, fn) { VAL_ = {}; return fn(); }

/* ---------- Carga inicial: todo de una vez. ver = huella de los datos (si el móvil ya los tiene, no se mandan) ---------- */
function huella_(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + s.length.toString(36); }
function getAllJson(ver) {
  var json = JSON.stringify(datos_()), id = huella_(json);
  return (ver && ver === id) ? '{"ver":"' + id + '","igual":1}' : '{"ver":"' + id + '","d":' + json + '}';
}
function urlApp() { return CONF.appUrl; }

/* ---------- 📷 Fotos: las nuevas van al cajón público «cooking-fotos» de Supabase ---------- */
var BUCKET_ = 'cooking-fotos';
function bytes_(base64) {
  var bin = atob(String(base64 || '')), n = bin.length, u8 = new Uint8Array(n);
  for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
/* Sube la foto y devuelve {id: 'sb:ruta', url} (lo mismo que devolvía subirArchivo_ con Drive) */
function subeFoto_(carpeta, base64, mime) {
  mime = mime || 'image/jpeg';
  var ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
  var ruta = carpeta + '/' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7) + '.' + ext;
  return SB.storage.from(BUCKET_).upload(ruta, new Blob([bytes_(base64)], { type: mime }), { contentType: mime, upsert: false }).then(function (r) {
    if (r && r.error) throw new Error('No se ha podido subir la foto: ' + r.error.message);
    return { id: 'sb:' + ruta, url: SB.storage.from(BUCKET_).getPublicUrl(ruta).data.publicUrl };
  });
}
/* Foto desde un enlace (imagen, vídeo de YouTube o página web): la trae la función «conocimientos» de Supabase */
function fotoDeEnlace_(url) {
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
  return subeFoto_('recetas/' + recetaId, base64, mime).then(function (a) { return guardarBlob_(recetaId, a, tipo, pie, pasoId); });
}
function fotoDesdeEnlace(recetaId, url, tipo, pie, pasoId) {
  return fotoDeEnlace_(url).then(function (a) { return guardarBlob_(recetaId, a, tipo || 'principal', pie || '', pasoId || ''); });
}
function subirFotoEquipo(id, base64, mime) {
  return subeFoto_('cocina/' + id, base64, mime).then(function (a) { return guardarFotoEquipo_(id, a); });
}
function fotoEquipoDesdeEnlace(id, url) { return fotoDeEnlace_(url).then(function (a) { return guardarFotoEquipo_(id, a); }); }

/* ---------- 🛒 Lista de la compra: directo a su tabla de Supabase (compra_productos) ----------
 * La misma lógica que enviarALista de Código.gs: si el producto ya está en la «Lista Super» lo vuelve a poner como pendiente;
 * si no, lo añade al final. Guarda quién lo pide (quien/cuando) para que salga con su carita en la Lista.
 * Todo se guarda como texto, igual que lo guarda la app de la Lista. */
var COMPRA_ = 'compra_productos';
function enviarALista(items, receta, persona) {
  return rest_('GET', COMPRA_ + '?select=*&order=pos.asc.nullslast,id.asc').then(function (t) {
    var filas = JSON.parse(t || '[]'), ahora = Date.now(), mapa = {}, maxPos = 1;
    filas.forEach(function (r) {
      if (Number(r.pos) > maxPos) maxPos = Number(r.pos);
      if (r.lista !== 'super') return;
      var k = nl_(r.nombre); if (k && !mapa[k]) mapa[k] = r;
    });
    var nuevos = 0, reactivados = 0, yaEstaban = 0, cambios = [], altas = [], vistos = {};
    (items || []).forEach(function (it) {
      var k = nl_(it.nombre); if (!k) return;
      var r = mapa[k];
      var nota = 'Receta: ' + receta + (it.detalle ? ' (' + it.detalle + ')' : '');
      if (r) {
        if (r.estado === 'lista' || vistos[k]) { yaEstaban++; return; }
        vistos[k] = 1;
        var c = { id: r.id, estado: 'lista', actualizado: String(ahora), veces: String((Number(r.veces) || 0) + 1), nota: nota };
        if (persona) { c.por = persona; c.quien = persona; c.cuando = String(ahora); }
        cambios.push(c); reactivados++;
      } else if (vistos[k]) { yaEstaban++; }
      else {
        vistos[k] = 1;
        altas.push({ id: 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 7), lista: 'super', nombre: String(it.nombre), categoria: null, estado: 'lista',
          cantidad: '1', nota: nota, veces: '1', actualizado: String(ahora), por: persona || null, supermercado: null, quien: persona || null,
          cuando: persona ? String(ahora) : null, pos: ++maxPos });
        nuevos++;
      }
    });
    var p = Promise.resolve();
    if (cambios.length) p = p.then(function () { return rest_('POST', COMPRA_ + '?on_conflict=id', cambios, { Prefer: 'resolution=merge-duplicates,return=minimal' }); });
    if (altas.length) p = p.then(function () { return rest_('POST', COMPRA_, altas, { Prefer: 'return=minimal' }); });
    return p.then(function () { return { nuevos: nuevos, reactivados: reactivados, yaEstaban: yaEstaban }; });
  });
}

/* ---------- Cargar de Supabase ---------- */
function token_() {
  return SB.auth.getSession().then(function (r) {
    var s = r && r.data && r.data.session;
    if (!s) throw new Error('Se ha cerrado la sesión: vuelve a entrar');
    return s.access_token;
  });
}
function rest_(metodo, ruta, cuerpo, extra) {
  return token_().then(function (tk) {
    var h = Object.assign({ apikey: CONF.key, Authorization: 'Bearer ' + tk }, extra || {});
    var o = { method: metodo, headers: h };
    if (cuerpo !== undefined) { h['Content-Type'] = 'application/json'; o.body = JSON.stringify(cuerpo); }
    return fetch(CONF.url + '/rest/v1/' + ruta, o);
  }).then(function (r) {
    if (r.status >= 300) return r.text().then(function (t) { throw new Error('Base de datos ' + r.status + ': ' + t.slice(0, 300)); });
    return r.status === 204 ? '' : r.text();
  });
}
function bajarTabla_(nombre) {
  var def = DB_DEF_[nombre];
  function trozo(desde) {
    return rest_('GET', def.tabla + '?select=*&order=' + (def.orden || 'pos.asc'), undefined, { 'Range-Unit': 'items', Range: desde + '-' + (desde + 999) })
      .then(function (t) { return JSON.parse(t || '[]'); });
  }
  function resto(desde, acum) { return trozo(desde).then(function (L) { acum = acum.concat(L); return L.length === 1000 ? resto(desde + 1000, acum) : acum; }); }
  return resto(0, []).then(function (L) { RAW_[nombre] = L; delete DB_[nombre]; });
}
var TODAS_ = Object.keys(DB_DEF_).filter(function (n) { return DB_DEF_[n].tabla; });   // las 10 de Cooking y los canales
function cargar_(fresco) {
  var faltan = TODAS_.filter(function (n) { return fresco || (!DB_[n] && !RAW_[n]); });
  return Promise.all(faltan.map(bajarTabla_));
}
function recargarTodo_() { DB_ = {}; RAW_ = {}; SALIDA_ = []; TRABAJOS_ = []; VIEJO_ = false; return cargar_(true); }

/* ---------- Guardar en Supabase lo preparado por dbFlush_ ---------- */
function enviar_() {
  var lista = SALIDA_; SALIDA_ = [];
  var p = Promise.resolve();
  lista.forEach(function (x) {
    if (x.tipo === 'upsert') {
      for (var i = 0; i < x.filas.length; i += 500) (function (trozo) {
        p = p.then(function () { return rest_('POST', x.tabla + '?on_conflict=' + x.pk, trozo, { Prefer: 'resolution=merge-duplicates,return=minimal' }); });
      })(x.filas.slice(i, i + 500));
    } else {
      for (var j = 0; j < x.claves.length; j += 50) (function (trozo) {
        var l = x.texto ? trozo.map(function (v) { return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }).join(',') : trozo.join(',');
        p = p.then(function () { return rest_('DELETE', x.tabla + '?' + x.pk + '=in.' + encodeURIComponent('(' + l + ')'), undefined, { Prefer: 'return=minimal' }); });
      })(x.claves.slice(j, j + 50));
    }
  });
  return p;
}

/* ---------- Las funciones que llama la página (las mismas que usaba con Apps Script) ---------- */
var PERMITIDAS_ = ['getAllJson', 'urlApp', 'getCanales', 'guardarCanal', 'borrarCanal', 'guardarReceta', 'borrarReceta',
  'guardarNota', 'borrarNota', 'setFavoritas', 'guardarPlan', 'borrarPlan', 'guardarEquipo', 'borrarEquipo',
  'subirFotoEquipo', 'fotoEquipoDesdeEnlace', 'guardarTruco', 'borrarTruco', 'setConfig', 'subirFoto', 'fotoDesdeEnlace',
  'borrarFotoGaleria', 'enviarALista'];
var API_ = {};
PERMITIDAS_.forEach(function (fn) { API_[fn] = eval(fn); });

var COLA_ = Promise.resolve();
function enFila_(f) { var p = COLA_.then(f); COLA_ = p.catch(function () {}); return p; }

function ejecutar_(fn, args, reintento) {
  var f = API_[fn];
  if (!f) return Promise.reject(new Error('La web no sabe hacer «' + fn + '»'));
  var antes = VIEJO_ ? recargarTodo_() : Promise.resolve();
  return antes.then(function () { return cargar_(false); }).then(function () {
    var r, error = null;
    TRABAJOS_ = []; VAL_ = {};
    try { r = f.apply(null, args); } catch (e) { error = e; }
    if (error && /^FALTA:/.test(error.message) && !reintento) { SALIDA_ = []; TRABAJOS_ = []; VIEJO_ = true; return ejecutar_(fn, args, true); }
    var asincrono = r && typeof r.then === 'function';
    return (asincrono ? r : Promise.resolve(r)).then(function (x) { r = x; }, function (e) { error = error || e; }).then(function () {
      if (error) {
        // como en la app de Apps Script con Supabase: si algo falla a mitad, no se guarda nada
        SALIDA_ = []; TRABAJOS_ = []; VIEJO_ = true;
        throw error;
      }
      dbFlush_();
      var borrarArch = TRABAJOS_; TRABAJOS_ = [];
      return enviar_().then(function () {
        if (borrarArch.length) SB.storage.from(BUCKET_).remove(borrarArch).then(function () {}, function () {});
        return r;
      }, function (e) {
        VIEJO_ = true;
        throw new Error('No se ha podido guardar: ' + (e && e.message ? e.message : e));
      });
    });
  });
}

/* ---------- Tiempo real: lo que guarda otro de casa (o Claude) entra solo ---------- */
var TABLA_A_HOJA_ = {};
function aplicarCambio_(tabla, ev) {
  var nombre = TABLA_A_HOJA_[tabla]; if (!nombre) return false;
  var st = DB_[nombre];
  if (!st) { if (RAW_[nombre]) { dbStore_(nombre); st = DB_[nombre]; } else return false; }
  var def = DB_DEF_[nombre], pk = def.pk, c = st.cab.indexOf(pk);
  var busca = function (k) { for (var i = 0; i < st.rows.length; i++) if (String(st.rows[i][c]).trim() === k) return i; return -1; };
  if (ev.eventType === 'DELETE') {
    var kd = String((ev.old || {})[pk]); var id = busca(kd);
    if (id < 0) return false;
    st.rows.splice(id, 1); st.ids.splice(id, 1); delete st.orig[kd]; return true;
  }
  var row = ev.new || {};
  // ⚠️ Supabase no manda las columnas largas que no han cambiado (p. ej. notas de más de ~2 KB):
  // si una columna no viene en el aviso, se conserva la que ya teníamos (si no, la nota se quedaría vacía)
  var i0 = busca(String(row[pk] == null ? '' : row[pk]).trim()), prev = i0 >= 0 ? st.rows[i0] : null;
  var fila = st.cab.map(function (col, n) { return (prev && !(col in row)) ? prev[n] : dbACelda_(row[col], dbTipo_(def, col)); });
  var o = dbFilaABase_(nombre, st.cab, fila); if (!o) return false;
  var k = String(o[pk]), ser = JSON.stringify(o);
  if (st.orig[k] === ser) return false;      // es lo que acabamos de guardar nosotros
  var i = busca(k);
  if (i >= 0) st.rows[i] = fila; else { st.rows.push(fila); st.ids.push(null); }
  st.orig[k] = ser;
  return true;
}
var CAMBIO_T_ = null;
function escuchar_() {
  TODAS_.forEach(function (n) { TABLA_A_HOJA_[DB_DEF_[n].tabla] = n; });
  var canal = SB.channel('cooking');
  Object.keys(TABLA_A_HOJA_).forEach(function (t) {
    canal.on('postgres_changes', { event: '*', schema: 'public', table: t }, function (ev) {
      enFila_(function () {
        if (aplicarCambio_(t, ev) && AL_CAMBIAR_) { clearTimeout(CAMBIO_T_); CAMBIO_T_ = setTimeout(AL_CAMBIAR_, 400); }
      });
    });
  });
  canal.subscribe(function (estado) { if (estado === 'CHANNEL_ERROR' || estado === 'TIMED_OUT') VIEJO_ = true; });
}

return {
  iniciar: function (conf, sb, alCambiar) { Object.assign(CONF, conf); SB = sb; AL_CAMBIAR_ = alCambiar; VIEJO_ = true; escuchar_(); },
  llamar: function (fn, args) { return enFila_(function () { return ejecutar_(fn, args || [], false); }); },
  viejo: function () { VIEJO_ = true; },
  _prueba: { aplicarCambio: aplicarCambio_, DB: function () { return DB_; } }
};
})();

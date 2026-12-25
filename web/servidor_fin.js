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
      var r = indexedDB.open('cooking', 1);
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

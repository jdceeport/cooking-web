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

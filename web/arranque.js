// ===================== 🍳 Cooking (nivel 2): entrar con Google y hablar directamente con Supabase =====================
// Pueden entrar Juan Diego, Toñi, Alba y Sofía: lo decide la base de datos con mt_familia().
var SB_URL = 'https://dpfmkwdoyoqyiiuvbubk.supabase.co';
var SB_KEY = 'sb_publishable_PXryF7wUWI9ppgXf6J8GCA_9AecWnkW';   // clave pública: está pensada para ir en la web (los datos los protege Supabase)
var SBC = supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'cook-auth' } });
var ICONO_G = '<svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
// El nombre que da Supabase → la persona de Cooking (Config › personas)
var PERSONA_DE = { 'Juan Diego': 'JD', 'Toñi': 'Toñi', 'Alba': 'Alba', 'Sofía': 'Sofía' };
function $w(id) { return document.getElementById(id); }
function escW(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function pantallaEntrar() {
  var e = $w('entrada'); e.style.display = '';
  e.innerHTML = '<div style="font-size:54px">🍳</div><h1>Cooking</h1><p>Entra con tu cuenta de Google.</p>' +
    '<button class="google" id="bG">' + ICONO_G + 'Entrar con Google</button>';
  $w('bG').onclick = function () {
    SBC.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
  };
}
function pantallaSinAcceso(email) {
  var e = $w('entrada'); e.style.display = '';
  e.innerHTML = '<div style="font-size:54px">🔒</div><h1>Sin acceso</h1><p>La cuenta <b>' + escW(email) + '</b> no puede entrar en Cooking. Pídele a Juan Diego que la añada.</p>' +
    '<button class="sec" id="bS">Entrar con otra cuenta</button>';
  $w('bS').onclick = function () { SBC.auth.signOut().then(function () { location.href = location.origin + location.pathname; }); };
}
/* Algo ha cambiado fuera (otro de casa, Claude…): se cambia en la página lo que ya hay en memoria, sin molestar si estás editando */
function refrescoDeFuera(pestanas) {
  if (!ABIERTA_) return;
  aplicar(SERVIDOR.datos(pestanas));
  if (!YO || cfgL('personas').indexOf(YO) < 0) { if (!document.querySelector('#main .who')) elegirYo(true); return; }
  repinta();
  if (pestanas.indexOf('Recetas') >= 0 || pestanas.indexOf('Fotos') >= 0 || pestanas.indexOf('Pasos') >= 0 || pestanas.indexOf('Equipo') >= 0) guardaFotos(4000);
}
/* Lo creado aquí ya tiene su número definitivo (R-234): se cambia en todo lo que está a la vista o a medio editar */
function ponNumeros(ids) {
  if (!ABIERTA_) return;
  var es = function (v) { return ids[v] !== undefined; }, txt = function (s) { return s.replace(/\d{16}/g, function (m) { return ids[m] || m; }); };
  var dentro = function (o, hondo) {
    if (!o || typeof o !== 'object' || hondo > 5) return;
    Object.keys(o).forEach(function (k) { var v = o[k]; if (typeof v === 'number' ? es(v) : typeof v === 'string' && /\d{16}/.test(v) && txt(v) !== v) o[k] = typeof v === 'number' ? ids[v] : txt(v); else if (v && typeof v === 'object' && !v.nodeType) dentro(v, hondo + 1); });
  };
  if (es(ACTUAL)) ACTUAL = ids[ACTUAL]; if (es(RAC_ID)) RAC_ID = ids[RAC_ID];
  [E, PE, EQ, PC_IDS, CK.P].forEach(function (o) { dentro(o, 0); });
  aplicar(SERVIDOR.datos());
  document.querySelectorAll('#main *, #caja, #caja *, #cocina *').forEach(function (el) {
    for (var i = 0; i < el.attributes.length; i++) { var at = el.attributes[i]; if (/\d{16}/.test(at.value)) { var n = txt(at.value); if (n !== at.value) el.setAttribute(at.name, n); } }
  });
  repinta();
}

/* ---------- 📴 Aviso de conexión: una barra fina bajo la cabecera ---------- */
var RED_ = { mala: 0, pend: 0, hubo: 0, nueva: false };
function pintaBarra() {
  var b = $w('redbar'), txt = '';
  if (!b) { b = document.createElement('div'); b.id = 'redbar'; b.onclick = function () { if (RED_.nueva && !RED_.mala) { if (VISTA !== 'editor' || confirm('Estás editando una receta sin guardar. ¿Actualizar igualmente?')) location.reload(); } else SERVIDOR.volver(0); }; document.querySelector('header').insertAdjacentElement('afterend', b); }
  if (RED_.mala && Date.now() - RED_.mala > 2400) txt = '📴 Sin conexión' + (RED_.pend ? ' · ' + RED_.pend + (RED_.pend === 1 ? ' cambio guardado aquí, se envía solo' : ' cambios guardados aquí, se envían solos') : ' · puedes seguir usando las recetas');
  else if (RED_.nueva) txt = '🔄 Hay una versión nueva · toca para actualizar';
  if (b.textContent !== txt) { b.textContent = txt; b.className = txt ? 'on np' : ''; b.style.top = document.querySelector('header').offsetHeight + 'px'; }
}
function alEstado(e) {
  RED_.pend = e.pendientes;
  if (e.sinRed) { if (!RED_.mala) { RED_.mala = Date.now(); setTimeout(pintaBarra, 2500); } if (RED_.pend) RED_.hubo = RED_.pend; }
  else if (!e.pendientes && RED_.mala) {
    if (RED_.hubo && Date.now() - RED_.mala > 2400) toast(RED_.hubo === 1 ? '✅ Enviado el cambio que tenías pendiente' : '✅ Enviados los ' + RED_.hubo + ' cambios que tenías pendientes');
    RED_.mala = 0; RED_.hubo = 0;
  }
  pintaBarra();
}

/* ---------- 📷 Las fotos de las recetas, guardadas en el dispositivo (sw.js) para verlas también sin conexión ---------- */
var FOTOS_T_ = null;
function guardaFotos(ms) {
  if (!('serviceWorker' in navigator)) return;
  clearTimeout(FOTOS_T_);
  FOTOS_T_ = setTimeout(function () {
    if (navigator.connection && navigator.connection.saveData) return;      // con «ahorro de datos», solo las que se van viendo
    var U = {}; [[D.recetas, 'foto'], [D.fotos, 'url'], [D.pasos, 'foto'], [D.equipo, 'foto']].forEach(function (x) { (x[0] || []).forEach(function (o) { if (/^https:/.test(o[x[1]] || '')) U[o[x[1]]] = 1; }); });
    navigator.serviceWorker.ready.then(function (r) { if (r.active) r.active.postMessage({ tipo: 'fotos', urls: Object.keys(U) }); }).catch(function () {});
  }, ms);
}

/* La sesión guardada en el dispositivo (para abrir al momento, sin esperar a la red) */
function sesionLocal() { try { var s = JSON.parse(localStorage.getItem('cook-auth') || 'null'); return s && s.refresh_token && s.user ? s : null; } catch (e) { return null; } }

var ABIERTA_ = false;
function abreApp() {
  if (ABIERTA_) return; ABIERTA_ = true;
  $w('entrada').style.display = 'none';
  if (location.search) history.replaceState(null, '', location.pathname);
  aplicar(SERVIDOR.datos()); window.RECETAS_OK = 1;
  if (entrar()) pintar();
  guardaFotos(6000);
  try { localStorage.removeItem('cook_cache2'); } catch (e) {}      // la copia de antes: ahora está en IndexedDB
}
/* La primera vez, «¿quién eres?» ya viene contestado por la cuenta con la que has entrado */
function ponPersona(familia) {
  try { if (!localStorage.getItem('rec_yo') && PERSONA_DE[familia]) { localStorage.setItem('rec_yo', PERSONA_DE[familia]); YO = PERSONA_DE[familia]; if (ABIERTA_) { pintaYo(); pintar(); } } } catch (e) {}
}

// Arranca cuando la página ya está montada
document.addEventListener('DOMContentLoaded', function arrancarWeb() {
  var local = sesionLocal(), correo = local && local.user.email;
  SERVIDOR.iniciar({ url: SB_URL, key: SB_KEY, appUrl: location.origin + location.pathname }, SBC, {
    cambio: refrescoDeFuera, ids: ponNumeros, estado: alEstado,
    lista: function (familia) { ponPersona(familia); abreApp(); },
    fallo: function (e) { toast('⚠️ Un cambio no se ha podido guardar'); console.error(e); },
    perdida: function () { toast('⚠️ Otra persona ha borrado la receta que habías cambiado'); },
    sinAcceso: function () { SERVIDOR.olvidar(); pantallaSinAcceso(correo); }
  });
  // 1) Al momento, con lo que hay guardado en el dispositivo   2) por detrás, lo que haya cambiado
  var copia = local ? SERVIDOR.abrirCopia(local.user.id) : Promise.resolve(false);
  copia.then(function (hay) {
    if (hay) abreApp();
    var lento = setTimeout(function () { if (!ABIERTA_ && local) $w('entrada').querySelector('p').textContent = 'Sin conexión o muy lenta. Cooking se abrirá solo en cuanto responda.'; }, 7000);
    return SBC.auth.getSession().then(function (r) {
      var s = r.data && r.data.session;
      if (!s && !(local && sesionLocal())) { clearTimeout(lento); pantallaEntrar(); return; }
      s = s || local; correo = s.user.email;
      if (local && s.user.id !== local.user.id) { location.reload(); return; }
      SERVIDOR.conectar(s.user.id);
    });
  });
  SBC.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') { SERVIDOR.olvidar(); pantallaEntrar(); } });

  var oculta = 0, comprobada = Date.now();
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { oculta = Date.now(); SERVIDOR.guardaYa(); return; }
    var fuera = oculta ? Date.now() - oculta : 0; oculta = 0;
    SERVIDOR.volver(fuera);
    if (Date.now() - comprobada > 30 * 60000) { comprobada = Date.now(); fetch(location.pathname, { cache: 'no-cache' }).catch(function () {}); }   // ¿versión nueva? (sw.js avisa)
  });
  addEventListener('pagehide', function () { SERVIDOR.guardaYa(); });
  addEventListener('pageshow', function (e) { if (e.persisted) SERVIDOR.volver(60000); });
  addEventListener('online', function () { SERVIDOR.volver(60000); });

  // La app, guardada en el dispositivo (sw.js): abre al momento y también sin conexión
  if ('serviceWorker' in navigator) {
    var tocado = false; addEventListener('pointerdown', function () { tocado = true; }, { once: true, capture: true });
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (!e.data || e.data.tipo !== 'nueva') return;
      if (!tocado && performance.now() < 8000 && !document.querySelector('#modal.on') && document.activeElement === document.body) { location.reload(); return; }
      RED_.nueva = true; pintaBarra();
    });
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
});

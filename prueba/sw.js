/* 📲 Cooking guardada en el dispositivo (service worker)
   - La página se sirve al momento desde la copia guardada y, a la vez, se mira en GitHub Pages si hay una versión nueva.
     Si la hay, se guardan primero sus archivos y después la página (nunca queda a medias) y se avisa a la app.
   - Las fotos de las recetas también se guardan (dos tamaños), para verlas en la cocina sin conexión.
   - Los datos (Supabase) no pasan por aquí: los guarda servidor.js en IndexedDB. */
var CACHE = 'pruebacook-v1', FOTOS = 'pruebacook-fotos-v1';
var BASE = new URL('./', self.location.href).href;
var ARCHIVOS = /(?:src|href)="((?:supabase|servidor|arranque)\.js[^"]*|icon\.svg|manifest\.json)"/g;
var numero = function (t) { var m = t.match(/\/\*build:(\d+)\*\//); return m ? m[1] : ''; };

function actualiza() {
  return Promise.all([fetch(BASE, { cache: 'no-cache' }), caches.open(CACHE)]).then(function (x) {
    var r = x[0], c = x[1];
    if (!r.ok) return;
    return Promise.all([r.clone().text(), c.match(BASE).then(function (g) { return g ? g.text() : ''; })]).then(function (t) {
      if (!numero(t[0]) || numero(t[0]) === numero(t[1])) return;
      var urls = [], m; ARCHIVOS.lastIndex = 0; while ((m = ARCHIVOS.exec(t[0]))) urls.push(new URL(m[1], BASE).href);
      return Promise.all(urls.map(function (u) {
        return c.match(u).then(function (ya) {
          if (ya && u.indexOf('?v=') > 0) return;
          return fetch(u, { cache: 'no-cache' }).then(function (n) { if (!n.ok) throw new Error(u); return c.put(u, n); });
        });
      })).then(function () { return c.put(BASE, r); }).then(function () { return c.keys(); }).then(function (ks) {
        return Promise.all(ks.filter(function (k) { return k.url !== BASE && urls.indexOf(k.url) < 0; }).map(function (k) { return c.delete(k); }));
      }).then(function () {
        if (t[1]) return self.clients.matchAll({ type: 'window' }).then(function (cs) { cs.forEach(function (w) { w.postMessage({ tipo: 'nueva' }); }); });
      });
    });
  });
}

self.addEventListener('install', function (e) { self.skipWaiting(); e.waitUntil(actualiza()); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('pruebacook-') === 0 && k !== CACHE && k !== FOTOS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* ---------- 📷 Fotos ----------
   Las de Drive se piden a lh3.googleusercontent.com (el mismo sitio al que Drive redirige, pero sin el rodeo) en dos tamaños: 480 y 1200.
   Las de Supabase (cooking-fotos) se guardan tal cual. Una foto no cambia nunca: si se sustituye, tiene otro nombre. */
function foto(url) {
  var id, w;
  if (url.hostname === 'drive.google.com' && url.pathname === '/thumbnail' && (id = url.searchParams.get('id'))) {
    w = parseInt((url.searchParams.get('sz') || '').slice(1), 10) || 1600;
    w = w <= 480 ? 480 : w <= 1200 ? 1200 : 1600;
    return { id: id, w: w, clave: clave(id, w), red: 'https://lh3.googleusercontent.com/d/' + id + '=w' + w, otras: [clave(id, 1200), clave(id, 480)] };
  }
  if (/\.supabase\.co$/.test(url.hostname) && url.pathname.indexOf('/storage/v1/object/public/cooking-fotos/') === 0) return { id: url.href, w: 0, clave: url.href, red: url.href, otras: [] };
  return null;
}
function clave(id, w) { return BASE + 'fotos/' + id + '/' + w; }
function bajaFoto(c, f) {
  return fetch(f.red, { mode: 'cors', credentials: 'omit' }).then(function (r) {
    if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw new Error('foto ' + r.status);
    if (f.w === 1600) return r;
    return c.put(f.clave, r.clone()).then(function () { return r; }, function () { return r; });
  });
}
function daFoto(f, req) {
  return caches.open(FOTOS).then(function (c) {
    return c.match(f.clave).then(function (g) {
      return g || bajaFoto(c, f).catch(function () { return fetch(req); }).catch(function () {
        return Promise.all(f.otras.map(function (k) { return c.match(k); })).then(function (L) { return L.filter(Boolean)[0] || Response.error(); });
      });
    });
  });
}
/* La página manda la lista de fotos de todas las recetas: se bajan las que falten y se quitan las que ya no se usan */
var BAJANDO = false;
function guardaFotos(urls) {
  if (BAJANDO) return Promise.resolve(); BAJANDO = true;
  return caches.open(FOTOS).then(function (c) {
    return c.keys().then(function (ks) {
      var hay = {}, quiero = {}, faltan = [];
      ks.forEach(function (k) { hay[k.url] = 1; });
      urls.forEach(function (u) {
        var f = foto(new URL(u)); if (!f) return;
        (f.w ? [480, 1200] : [0]).forEach(function (w) {
          var x = w ? foto(new URL('https://drive.google.com/thumbnail?id=' + f.id + '&sz=w' + w)) : f;
          quiero[x.clave] = 1; if (!hay[x.clave]) faltan.push(x);
        });
      });
      var sobran = ks.filter(function (k) { return !quiero[k.url]; });
      var uno = function () { var f = faltan.shift(); return f ? bajaFoto(c, f).catch(function () {}).then(uno) : null; };
      return Promise.all([uno(), uno(), uno()]).then(function () { return Promise.all(sobran.map(function (k) { return c.delete(k); })); });
    });
  }).catch(function () {}).then(function () { BAJANDO = false; });
}
self.addEventListener('message', function (e) { if (e.data && e.data.tipo === 'fotos') e.waitUntil(guardaFotos(e.data.urls || [])); });

self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url), f = req.method === 'GET' && foto(url);
  if (f) { e.respondWith(daFoto(f, req)); return; }
  if (req.method !== 'GET' || url.href.indexOf(BASE) !== 0) return;
  var resto = url.pathname.slice(new URL(BASE).pathname.length);
  if (resto === '' || resto === 'index.html') {
    if (url.searchParams.has('v')) return;                                   // pruebas: siempre de la red
    var nueva = actualiza().catch(function () {});
    e.waitUntil(nueva);
    e.respondWith(caches.open(CACHE).then(function (c) { return c.match(BASE); }).then(function (g) { return g || fetch(req); }));
  } else if (/^(supabase|servidor|arranque)\.js$|^icon\.svg$|^manifest\.json$/.test(resto)) {
    e.respondWith(caches.open(CACHE).then(function (c) { return c.match(req); }).then(function (g) { return g || fetch(req); }));
  }
});

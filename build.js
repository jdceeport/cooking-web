// Construye la web de Cooking (nivel 2) a partir del código de Apps Script (carpeta ../cooking)
//   node build.js [carpeta de Cooking]
// Genera index.html, servidor.js y arranque.js. Si algo del original ha cambiado y no encaja, para con un aviso.
'use strict';
// Las librerías (supabase.js) se sirven desde este repo, no desde cdn.jsdelivr.net:
// algunos operadores españoles bloquean jsDelivr y la web no abría. Su huella SRI está en las etiquetas <script>.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const B = __dirname;
const SRC = path.resolve(process.argv[2] || path.join(B, '..', 'cooking'));
const lee = (...p) => fs.readFileSync(path.join(...p), 'utf8').replace(/\r\n/g, '\n');
const escribe = (f, s) => fs.writeFileSync(path.join(B, f), s, 'utf8');

function rep(s, a, b, n = 1) {
  const c = s.split(a).length - 1;
  if (c !== n) { console.error('No encuentro (' + c + ' veces, esperaba ' + n + '): ' + JSON.stringify(a.slice(0, 90))); process.exit(1); }
  return s.split(a).join(b);
}

// 1) El «servidor»: el mismo código de Apps Script, dentro de la página
const servidor = lee(B, 'web', 'servidor_ini.js') + '\n' + lee(SRC, 'CanalesDB.js') + '\n' + lee(SRC, 'Código.js') + '\n' + lee(B, 'web', 'servidor_fin.js');
const arranque = lee(B, 'web', 'arranque.js');
escribe('servidor.js', servidor);
escribe('arranque.js', arranque);
const v = crypto.createHash('md5').update(servidor + arranque).digest('hex').slice(0, 8);
const BUILD = String(Math.floor(Date.now() / 1000));

// 2) La página: Index.html con sus partes metidas dentro
let h = lee(SRC, 'Index.html');
['App1', 'App2', 'App4', 'App5', 'App3', 'Fotos'].forEach(n => { h = rep(h, "<?!= include('" + n + "') ?>", lee(SRC, n + '.html')); });
if (/<\?/.test(h)) { console.error('Queda una etiqueta <? ?> de Apps Script sin resolver'); process.exit(1); }
h = rep(h, '<base target="_top">\n', '');
h = rep(h, '</head>', `<meta name="theme-color" content="#b5482f">
<link rel="icon" href="icon.svg"><link rel="apple-touch-icon" href="icon.svg"><link rel="manifest" href="manifest.json">
<style>
.entrada{position:fixed;inset:0;z-index:200;background:#f7f3ec;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.entrada h1{margin:0;font-size:24px;color:#2a2420;font-family:Georgia,serif}.entrada p{margin:0;color:#7b6f64;max-width:340px;line-height:1.5}
.entrada .google{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #e7ddd0;border-radius:12px;padding:12px 20px;font-weight:600;font-size:15px;box-shadow:0 2px 8px #0001;cursor:pointer}
.entrada .sec{background:none;border:1px solid #e7ddd0;border-radius:10px;padding:8px 14px;cursor:pointer}
</style>
<script src="supabase.js" integrity="sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV"></script>
<script src="servidor.js?v=${v}"></script>
<script src="arranque.js?v=${v}"></script>
</head>`);
h = rep(h, '<body>', '<body>\n<div class="entrada" id="entrada"><div style="font-size:54px">🍳</div><h1>Cooking</h1><p>Cargando…</p></div>');
// google.script.run → el servidor de la página (con la misma cuenta de guardados pendientes)
h = rep(h, "return new Promise((ok,ko)=>google.script.run.withSuccessHandler(r=>{if(w){PEND--;guardaCache()}ok(r)}).withFailureHandler(e=>{if(w)PEND--;ko(e)})[fn](...args))}",
           "return SERVIDOR.llamar(fn,args).then(r=>{if(w){PEND--;guardaCache()}return r},e=>{if(w)PEND--;throw e})}");
// arranque: primero entrar con Google
h = rep(h, '\ncargar();\n', '\narrancarWeb(()=>cargar());\n');
// textos que hablaban de Apps Script
h = rep(h, 'No he podido obtener el enlace. Despliega la app como aplicación web y abre el enlace que termina en <b>/exec</b>.', 'No he podido obtener el enlace.');
// GitHub guarda la página en caché unos minutos: si hay una versión más nueva, se recarga sola (una vez)
h = h.replace('<head>', '<head>\n<script>/*build:' + BUILD + '*/(function(){try{var B="' + BUILD + '";' +
  'fetch(location.pathname,{cache:"no-cache"}).then(function(r){return r.text()}).then(function(t){' +
  'var m=t.match(/\\/\\*build:(\\d+)\\*\\//);if(m&&m[1]!==B&&sessionStorage.getItem("cook_rec")!==m[1]){sessionStorage.setItem("cook_rec",m[1]);location.reload()}' +
  '}).catch(function(){})}catch(e){}})();</script>');
escribe('index.html', h);
console.log('OK index.html ' + Math.round(h.length / 1024) + ' KB · servidor.js ' + Math.round(servidor.length / 1024) + ' KB');

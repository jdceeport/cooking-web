/* Prueba: la web (servidor dentro de la página) debe dar lo mismo que la app de Apps Script.
 *   node pruebas/probar-web.js        (usa el simulador de ../cooking/pruebas) */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = path.join(__dirname, '..', '..', 'cooking', 'pruebas');
const { Supabase, esquemaCooking, crearApp } = require(path.join(SIM, 'simulador.js'));
const { hojasDePrueba } = require(path.join(__dirname, 'datos.js'));

const PROPS = { SUPABASE_URL: 'https://abcdef.supabase.co', SUPABASE_KEY: 'clave-secreta' };
let ok = 0;
const paso = async (txt, fn) => { await fn(); ok++; console.log('✅ ' + txt); };
const limpio = x => JSON.parse(JSON.stringify(x === undefined ? null : x));

function crearWeb(supa) {
  const subidos = [], borrados = [], canales = [];
  const fetchSim = (url, o) => {
    const h = Object.assign({}, o.headers);
    if (h.Authorization !== 'Bearer tk') return Promise.resolve({ status: 401, text: () => Promise.resolve('sin sesión') });
    h.apikey = 'clave-secreta';                       // el simulador comprueba la clave; aquí da igual cuál
    const r = supa.fetch(url, { method: o.method, headers: h, payload: o.body });
    return Promise.resolve({ status: r.getResponseCode(), text: () => Promise.resolve(r.getContentText()) });
  };
  const SB = {
    auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'tk' } } }) },
    channel: () => { const c = { on: (a, b, f) => { canales.push(f); return c; }, subscribe: () => c }; return c; },
    storage: { from: b => ({
      upload: (ruta) => { subidos.push(b + '/' + ruta); return Promise.resolve({ data: {}, error: null }); },
      getPublicUrl: (ruta) => ({ data: { publicUrl: 'https://abcdef.supabase.co/storage/v1/object/public/' + b + '/' + ruta } }),
      remove: (L) => { borrados.push(...L); return Promise.resolve({}); } }) },
    functions: { invoke: (n, o) => Promise.resolve({ data: { resultado: 'https://img/' + encodeURIComponent(o.body.url) } }) }
  };
  const ctx = vm.createContext({ fetch: fetchSim, console, JSON, Math, Date, Object, Array, String, Number, RegExp, Error, Proxy, Intl, Promise,
    parseFloat, isNaN, Map, Set, encodeURIComponent, setTimeout, clearTimeout, atob: s => Buffer.from(s, 'base64').toString('binary'),
    Blob: class { constructor(p) { this.p = p; } }, Uint8Array, crypto: require('crypto').webcrypto });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'servidor.js'), 'utf8') + '\n;this.SERVIDOR = SERVIDOR;', ctx, { filename: 'servidor.js' });
  ctx.SERVIDOR.iniciar({ url: 'https://abcdef.supabase.co', key: 'pub', appUrl: 'https://jdceeport.github.io/cooking-web/' }, SB, () => {});
  const llamar = (fn, ...args) => ctx.SERVIDOR.llamar(fn, JSON.parse(JSON.stringify(args)));
  return { llamar, subidos, borrados, ctx };
}

(async () => {
  // Mundo A: la app de Apps Script con la hoja. Mundo W: hoja migrada a Supabase y la web encima.
  const A = crearApp(hojasDePrueba(), new Supabase(esquemaCooking()), Object.assign({}, PROPS));
  const supa = new Supabase(esquemaCooking());
  const M = crearApp(hojasDePrueba(), supa, Object.assign({}, PROPS));
  M.llamar('migrarCookingASupabase');
  supa.t.conocimientos_youtube.push({ id: 'x1', nombre: 'Javier Romero', url: 'https://y', tema: 'Cocina', estado: 'Siguiendo', valoracion: null, favorito: null, notas: null, creado: '2026-11-11', fuente_id: null, pos: 1 });
  const W = crearWeb(supa);
  const todo = async (app) => JSON.parse(app === A ? A.llamar('getAllJson', '') : await W.llamar('getAllJson', '')).d;

  await paso('la web carga exactamente lo mismo que la app de Apps Script', async () => {
    assert.deepStrictEqual(limpio(await todo(W)), limpio(await todo(A)));
  });
  await paso('getAllJson: si el móvil ya tiene los datos, responde «igual»', async () => {
    const j = JSON.parse(await W.llamar('getAllJson', ''));
    assert.strictEqual(JSON.parse(await W.llamar('getAllJson', j.ver)).igual, 1);
  });
  await paso('canales de cocina', async () => {
    const L = limpio(await W.llamar('getCanales'));
    assert.deepStrictEqual(L.map(c => c.nombre), ['Javier Romero']);
  });

  const ops = [
    ['guardarReceta', { nombre: 'Gazpacho', raciones: '4', t_prep: '15', grupos: 'Verduras', por: 'JD' },
      [{ cantidad: '1', unidad: 'kg', ingrediente: 'tomates' }, { cantidad: '1/2', ingrediente: 'pepino' }], [{ metodo: 'Batidora', tiempo: '2 min' }], [{ texto: 'Tritura' }, { texto: 'Enfría' }]],
    ['guardarReceta', { id: 2, nombre: 'Lentejas de la abuela', kcal: '520' }, [{ cantidad: '300', unidad: 'g', ingrediente: 'lentejas' }], null, null],
    ['guardarReceta', { id: 1, descripcion: 'Cambio sin tocar hijos' }],
    ['borrarReceta', 5],
    ['guardarNota', { receta_id: 1, persona: 'Sofía', tipo: 'nota', texto: 'Con más limón' }],
    ['guardarNota', { id: 3, receta_id: 2, persona: 'Alba', tipo: 'nota', texto: 'Editada', valoracion: '4' }],
    ['borrarNota', 2],
    ['setFavoritas', 1, ['JD', 'Toñi']],
    ['guardarPlan', { fecha: '2026-12-14', momento: 'Cena', receta_id: 6, personas: 'JD' }],
    ['guardarPlan', [{ id: 1, nota: 'sin sal' }, { fecha: '2026-12-15', momento: 'Comida', texto: 'Fuera' }]],
    ['borrarPlan', 2],
    ['guardarEquipo', { clase: 'aparato', nombre: 'Cosori', marca: 'Cosori', precio: '99,90', fecha_compra: '2025-01-10' }],
    ['guardarEquipo', { clase: 'utensilio', nombre: 'Mortero' }],
    ['guardarReceta', { id: 1, equipo: '1, 2' }],
    ['borrarEquipo', 1],
    ['guardarTruco', { titulo: 'Arroz suelto', texto: 'Lava el arroz', tema: 'Arroces', por: 'JD' }],
    ['borrarTruco', 1],
    ['setConfig', 'momentos', 'Desayuno,Comida,Cena'],
    ['borrarFotoGaleria', 1]
  ];
  for (const [fn, ...args] of ops) {
    await paso('mismo resultado que Apps Script: ' + fn + ' ' + JSON.stringify(args).slice(0, 50), async () => {
      const ra = limpio(A.llamar(fn, ...args)), rw = limpio(await W.llamar(fn, ...args));
      assert.deepStrictEqual(rw, ra);
      assert.deepStrictEqual(limpio(await todo(W)), limpio(await todo(A)));
    });
  }
  await paso('lo guardado está de verdad en Supabase', async () => {
    assert.ok(supa.t.cooking_recetas.some(r => r.nombre === 'Gazpacho'));
    assert.ok(!supa.t.cooking_recetas.some(r => r.id === 5));
    assert.strictEqual(supa.t.cooking_plan.length, 3);
  });
  await paso('subir una foto de receta: va a «cooking-fotos» y queda en la receta', async () => {
    const r = limpio(await W.llamar('subirFoto', 1, Buffer.from('jpg').toString('base64'), 'image/jpeg', 'principal', '', ''));
    assert.match(W.subidos[0], /^cooking-fotos\/recetas\/1\/.+\.jpg$/);
    assert.match(r.receta.foto, /storage\/v1\/object\/public\/cooking-fotos\/recetas\/1\//);
    assert.match(r.receta.foto_id, /^sb:recetas\/1\//);
    assert.strictEqual(supa.t.cooking_recetas.find(x => x.id === 1).foto, r.receta.foto);
  });
  await paso('foto de galería y borrarla: el archivo de Supabase también se borra', async () => {
    const r = limpio(await W.llamar('subirFoto', 2, Buffer.from('x').toString('base64'), 'image/png', 'galeria', 'emplatado', ''));
    const f = r.fotos.find(x => x.pie === 'emplatado');
    assert.match(f.file_id, /^sb:recetas\/2\/.+\.png$/);
    await W.llamar('borrarFotoGaleria', f.id);
    assert.deepStrictEqual(W.borrados, [f.file_id.slice(3)]);
  });
  await paso('foto desde un enlace (la trae la función de Supabase)', async () => {
    const r = limpio(await W.llamar('fotoDesdeEnlace', 6, 'youtu.be/abcdefghijk', 'principal', '', ''));
    assert.match(r.receta.foto, /^https:\/\/img\//);
  });
  await paso('foto de un aparato', async () => {
    const L = limpio(await W.llamar('subirFotoEquipo', 2, Buffer.from('y').toString('base64'), 'image/jpeg'));
    assert.match(L.find(e => e.id === 2).foto_id, /^sb:cocina\/2\//);
  });
  await paso('guardar un canal nuevo de cocina', async () => {
    const L = limpio(await W.llamar('guardarCanal', { nombre: 'Cocina con Toñi', url: 'https://yt/toni' }));
    assert.ok(L.some(c => c.nombre === 'Cocina con Toñi' && c.tema === 'Cocina'));
    assert.ok(supa.t.conocimientos_youtube.some(c => c.nombre === 'Cocina con Toñi'));
  });
  await paso('si algo falla a mitad, no se guarda nada', async () => {
    const antes = JSON.stringify(supa.t);
    await assert.rejects(W.llamar('guardarFotoEquipo_', 999, { id: '', url: 'u' }), /La web no sabe/);
    assert.strictEqual(JSON.stringify(supa.t), antes);
  });
  await paso('«A la lista de la compra»: reactiva lo que ya estaba en la Lista Super y añade lo nuevo al final', async () => {
    const cols = {}; ['id', 'lista', 'nombre', 'categoria', 'estado', 'cantidad', 'nota', 'veces', 'actualizado', 'por', 'supermercado', 'foto', 'prioridad',
      'congelado', 'bolsa', 'cajon', 'quien', 'cuando', 'stock', 'minimo', 'ideal', 'nivel', 'reponer'].forEach(c => { cols[c] = 'text'; }); cols.pos = 'int';
    supa.esquema.compra_productos = { pk: 'id', cols: cols };
    supa.t.compra_productos = [
      { id: 'p1', lista: 'super', nombre: 'Aceite de oliva', estado: 'historial', veces: '3', pos: 2 },
      { id: 'p2', lista: 'super', nombre: 'sal', estado: 'lista', veces: '1', pos: 3 },
      { id: 'p3', lista: 'despensa', nombre: 'Huevos', estado: 'lista', veces: '1', pos: 7 },
      { id: 'p4', lista: 'super', nombre: 'limón', estado: 'tachado', veces: '1', pos: 4 }
    ].map(r => Object.assign(Object.fromEntries(Object.keys(cols).map(c => [c, null])), r));
    const antes = JSON.stringify(supa.t.cooking_recetas);
    const r = limpio(await W.llamar('enviarALista', [{ nombre: 'aceite de  OLIVA' }, { nombre: 'Sal' }, { nombre: 'huevos', detalle: '2 ud' }, { nombre: 'Huevos' }, { nombre: 'Limon' }],
      'Tortilla', 'Toñi'));
    assert.deepStrictEqual(r, { nuevos: 1, reactivados: 2, yaEstaban: 2 });
    const P = supa.t.compra_productos, por = id => P.find(x => x.id === id);
    assert.strictEqual(por('p1').estado, 'lista'); assert.strictEqual(por('p1').veces, '4'); assert.strictEqual(por('p1').quien, 'Toñi');
    assert.strictEqual(por('p1').nota, 'Receta: Tortilla'); assert.match(por('p1').cuando, /^\d{13}$/);
    assert.strictEqual(por('p2').veces, '1');                                      // ya estaba pendiente: no se toca
    assert.strictEqual(por('p3').lista, 'despensa'); assert.strictEqual(por('p3').estado, 'lista');   // la Despensa no cuenta
    assert.strictEqual(por('p4').estado, 'lista'); assert.strictEqual(por('p4').veces, '2');
    const nuevo = P.find(x => !['p1', 'p2', 'p3', 'p4'].includes(x.id));
    assert.match(nuevo.id, /^p[0-9a-f]{7}$/);
    assert.deepStrictEqual([nuevo.lista, nuevo.nombre, nuevo.estado, nuevo.cantidad, nuevo.veces, nuevo.nota, nuevo.quien, nuevo.por, nuevo.pos],
      ['super', 'huevos', 'lista', '1', '1', 'Receta: Tortilla (2 ud)', 'Toñi', 'Toñi', 8]);
    assert.strictEqual(JSON.stringify(supa.t.cooking_recetas), antes);                 // Cooking no cambia
  });
  await paso('lo que guarda otro de casa entra en tiempo real', async () => {
    const fila = { id: 99, receta_id: 1, persona: 'Alba', tipo: 'favorita', texto: null, valoracion: null, fecha: '2026-12-12', pos: null };
    supa.t.cooking_notas.push(fila);
    W.ctx.SERVIDOR._prueba.aplicarCambio('cooking_notas', { eventType: 'INSERT', new: fila });
    const d = await todo(W);
    assert.ok(d.notas.some(n => n.id === 99 && n.persona === 'Alba'));
    W.ctx.SERVIDOR._prueba.aplicarCambio('cooking_notas', { eventType: 'DELETE', old: { id: 99 } });
    assert.ok(!(await todo(W)).notas.some(n => n.id === 99));
  });
  console.log('\n' + ok + ' pruebas de la web superadas');
})().catch(e => { console.error('❌', e); process.exit(1); });

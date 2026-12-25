/* Prueba: la web (servidor dentro de la página) debe dar lo mismo que la app de Apps Script.
 *   node pruebas/probar-web.js        (usa el simulador de ../cooking/pruebas) */
'use strict';
const assert = require('assert'), path = require('path');
const SIM = path.join(__dirname, '..', '..', 'cooking', 'pruebas');
const { Supabase, esquemaCooking, crearApp } = require(path.join(SIM, 'simulador.js'));
const { hojasDePrueba } = require(path.join(__dirname, 'datos.js'));
const { Mundo, App } = require('./nube.js');

const PROPS = { SUPABASE_URL: 'https://abcdef.supabase.co', SUPABASE_KEY: 'clave-secreta' };
let ok = 0;
const paso = async (txt, fn) => { await fn(); ok++; console.log('✅ ' + txt); };
const limpio = x => JSON.parse(JSON.stringify(x === undefined ? null : x));

/* La web (servidor.js) con una nube de mentira que tiene dentro lo migrado. Cada llamada espera a que se haya guardado y cambia los números provisionales */
async function crearWeb(supa) {
  const M = new Mundo(5); Object.keys(supa.t).forEach(t => { if (M.T[t]) M.T[t] = supa.t[t]; });
  const app = new App(M, { nombre: 'JD', red: 'bien' }); await M.pasa(2000); assert.ok(app.lista);
  const llamar = async (fn, ...args) => {
    let x, e; app.S.llamar(fn, limpio(args)).then(r => { x = r; }, r => { e = r; });
    await M.pasa(3000); if (e) throw e; assert.strictEqual(app.S.estado().pendientes, 0); assert.deepStrictEqual(app.errores, []);
    return JSON.parse(JSON.stringify(x === undefined ? null : x).replace(/\d{16}/g, k => app.ids[k] || k));
  };
  return { llamar, M, app, subidos: app.subidos, borrados: app.borrados, supa: { t: M.T } };
}

(async () => {
  // Mundo A: la app de Apps Script con la hoja. Mundo W: hoja migrada a Supabase y la web encima.
  const A = crearApp(hojasDePrueba(), new Supabase(esquemaCooking()), Object.assign({}, PROPS));
  const supa = new Supabase(esquemaCooking());
  const M = crearApp(hojasDePrueba(), supa, Object.assign({}, PROPS));
  M.llamar('migrarCookingASupabase');
  supa.t.conocimientos_youtube.push({ id: 'x1', nombre: 'Javier Romero', url: 'https://y', tema: 'Cocina', estado: 'Siguiendo', valoracion: null, favorito: null, notas: null, creado: '2026-11-11', fuente_id: null, pos: 1 });
  const W = await crearWeb(supa); Object.defineProperty(supa, 't', { get: () => W.M.T });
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
    W.M.compra = [{ lista: 'super', nombre: 'Aceite de oliva', estado: 'historial' }, { lista: 'super', nombre: 'sal', estado: 'lista' }, { lista: 'despensa', nombre: 'Huevos', estado: 'lista' }, { lista: 'super', nombre: 'limón', estado: 'tachado' }];
    const antes = JSON.stringify(supa.t.cooking_recetas);
    const r = limpio(await W.llamar('enviarALista', [{ nombre: 'aceite de  OLIVA' }, { nombre: 'Sal' }, { nombre: 'huevos', detalle: '2 ud' }, { nombre: 'Huevos' }, { nombre: 'Limon' }], 'Tortilla', 'Toñi'));
    assert.deepStrictEqual(r, { nuevos: 1, reactivados: 2, yaEstaban: 2 });
    assert.deepStrictEqual(W.M.compra[4], { lista: 'super', nombre: 'huevos', estado: 'lista', nota: 'Receta: Tortilla (2 ud)', quien: 'Toñi' });
    assert.strictEqual(JSON.stringify(supa.t.cooking_recetas), antes);                 // Cooking no cambia
  });
  await paso('lo que guarda otro de casa entra en tiempo real', async () => {
    const fila = { id: 99, receta_id: 1, persona: 'Alba', tipo: 'favorita', texto: null, valoracion: null, fecha: '2026-12-12', pos: null };
    W.M.pon('cooking_notas', fila); await W.M.pasa(1000);
    assert.ok((await todo(W)).notas.some(n => n.id === 99 && n.persona === 'Alba'));
    W.M.quita('cooking_notas', 99); await W.M.pasa(1000);
    assert.ok(!(await todo(W)).notas.some(n => n.id === 99));
  });
  console.log('\n' + ok + ' pruebas de la web superadas'); process.exit(0);
})().catch(e => { console.error('❌', e); process.exit(1); });

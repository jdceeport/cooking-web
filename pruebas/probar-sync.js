/* Sincronización: varios móviles, cortes, cierres y choques.   node pruebas/probar-sync.js [partidas] [semilla inicial] */
'use strict';
const assert = require('assert');
const { Mundo, App, ORDEN } = require('./nube.js');
let ok = 0, mal = 0;
const caso = async (txt, f) => { try { await f(); ok++; console.log('✅ ' + txt); } catch (e) { mal++; console.log('❌ ' + txt + '\n   ' + (e.stack || e).toString().split('\n').slice(0, 6).join('\n   ')); } };
function mundo(semilla) {
  const M = new Mundo(semilla);
  [['personas', 'JD,Toñi,Alba,Sofía'], ['grupos', 'Carnes,Pescados,Otra'], ['iconos_grupos', 'Carnes=🥩|Pescados=🐟']].forEach(([clave, valor]) => M.pon('cooking_config', { clave, valor }));
  [[1, 'Lubina'], [2, 'Lentejas'], [3, 'Tortilla']].forEach(([id, nombre]) => M.pon('cooking_recetas', { id, nombre, kcal: '100', creado: '2026-11-11', actualizado: '2026-11-11' }));
  [[1, 1, 'lubinas'], [2, 1, 'limón'], [3, 2, 'sal'], [4, 3, 'huevos']].forEach(([id, receta_id, ingrediente], i) => M.pon('cooking_ingredientes', { id, receta_id, ingrediente, orden: i + 1 }));
  M.pon('cooking_pasos', { id: 1, receta_id: 1, orden: 1, texto: 'Hornea' });
  M.pon('cooking_plan', { id: 1, fecha: '2026-12-25', momento: 'Comida', receta_id: 1, personas: 'JD', por: 'JD' });
  M.compra = [{ lista: 'super', nombre: 'sal', estado: 'historial' }];
  return M;
}
const nuevo = async (M, nombre, red) => { const d = { nombre, red: red || 'bien', desfase: M.entre(-90000, 90000) }; const a = new App(M, d); await M.pasa(1500); return a; };
const T = (M, t) => M.T['cooking_' + t];
const una = (M, t, f) => { const L = T(M, t).filter(f); assert.strictEqual(L.length, 1, t + ': hay ' + L.length); return L[0]; };
const vac = o => { const x = {}; Object.keys(o).sort().forEach(k => { x[k] = o[k] === null || o[k] === undefined ? '' : String(o[k]); }); return x; };
function iguales(M, apps) {
  apps.forEach(a => {
    const DB = a.S._prueba.DB(); let vistas = 0;
    Object.keys(DB).forEach(n => {
      const st = DB[n], t = ORDEN.find(x => x === 'cooking_' + n.toLowerCase()) || 'conocimientos_youtube', pk = M.E[t].pk, x = {}, y = {}; vistas++;
      Object.keys(st.orig).forEach(k => { x[k] = vac(JSON.parse(st.orig[k])); });
      M.T[t].forEach(r => { const o = {}; st.cab.forEach(c => { o[c] = r[c]; }); y[String(r[pk])] = vac(o); });
      assert.deepStrictEqual(x, y, a.disp.nombre + ' no ve lo mismo que la nube en ' + n + '\n' + JSON.stringify(Object.keys(x).filter(k => JSON.stringify(x[k]) !== JSON.stringify(y[k])).map(k => [x[k], y[k]])).slice(0, 600));
      assert.strictEqual(st.rows.length, Object.keys(st.orig).length, n + ': filas de más'); assert.strictEqual(st.ids.length, st.rows.length);
      assert.ok(!/\d{16}/.test(JSON.stringify(st.rows)), n + ': queda un número provisional');
    });
    assert.strictEqual(vistas, 11); assert.strictEqual(a.S.estado().pendientes, 0); assert.strictEqual(a.errores.length, 0, String(a.errores[0] && a.errores[0].stack)); assert.strictEqual(a.fallos, 0, String(a.ultimo));
  });
  assert.ok(!/\d{16}/.test(JSON.stringify(M.T)), 'provisional en la nube');
  ['ingredientes', 'pasos', 'notas', 'fotos', 'metodos'].forEach(h => T(M, h).forEach(x => assert.ok(T(M, 'recetas').some(r => r.id === x.receta_id), h + ' de una receta que no existe')));
}
const receta = (n, ing) => [{ nombre: n, grupos: 'Carnes' }, (ing || ['uno', 'dos']).map(x => ({ ingrediente: x + ' de ' + n })), [], [{ texto: 'Paso de ' + n }]];
(async () => {
  const N = Number(process.argv[2] || 150), S0 = Number(process.argv[3] || 1);
  if (S0 === 1) {
  await caso('el cambio se ve al instante, sin esperar a la red, y llega a los demás', async () => {
    const M = mundo(3), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Toñi'), t = M.t;
    await a.hacer('guardarReceta', { id: 1, kcal: '333' }); assert.strictEqual(M.t, t); assert.strictEqual(String(a.datos().recetas.find(r => r.id == 1).kcal), '333'); assert.strictEqual(T(M, 'recetas')[0].kcal, '100');
    await M.pasa(1200); assert.strictEqual(T(M, 'recetas')[0].kcal, '333'); assert.ok(b.avisos >= 1); iguales(M, [a, b]);
  });
  await caso('dos personas cambian cosas distintas de la misma receta a la vez: se quedan las dos', async () => {
    const M = mundo(4), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Alba');
    a.hacer('guardarReceta', { id: 1, kcal: '1' }); b.hacer('guardarReceta', { id: 1, raciones: '9' }); await M.pasa(4000);
    const r = una(M, 'recetas', x => x.id === 1); assert.strictEqual(r.kcal, '1'); assert.strictEqual(r.raciones, '9'); iguales(M, [a, b]);
  });
  await caso('lo mío no parpadea mientras llega lo de otro', async () => {
    for (let g = 0; g < 12; g++) { const M = mundo(100 + g), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Alba'); b.hacer('guardarReceta', { id: 1, raciones: '9' }); await M.pasa(g * 25); a.hacer('guardarReceta', { id: 1, kcal: '1' });
      for (let i = 0; i < 100; i++) { await M.pasa(20); assert.strictEqual(String(a.datos().recetas.find(r => r.id == 1).kcal), '1'); } iguales(M, [a, b]); }
  });
  await caso('dos crean una receta a la vez: números distintos y cada una con lo suyo', async () => {
    const M = mundo(5), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Alba');
    a.hacer('guardarReceta', ...receta('A')); b.hacer('guardarReceta', ...receta('B')); await M.pasa(5000);
    const A = una(M, 'recetas', r => r.nombre === 'A'), B = una(M, 'recetas', r => r.nombre === 'B'); assert.deepStrictEqual([A.id, B.id].sort(), [4, 5]);
    [A, B].forEach(r => { assert.deepStrictEqual(T(M, 'ingredientes').filter(i => i.receta_id === r.id).map(i => i.ingrediente).sort(), ['dos de ' + r.nombre, 'uno de ' + r.nombre]); }); iguales(M, [a, b]);
  });
  await caso('sin conexión: receta nueva, con nota, favorita, plan y edición; se cierra, se abre y al volver se envía una vez', async () => {
    const M = mundo(6), d = { nombre: 'JD', red: 'bien' }; let a = new App(M, d); await M.pasa(2000); d.red = 'corte';
    const r = await a.hacer('guardarReceta', ...receta('Nueva')); const id = r.guardada; assert.ok(id >= 1e15); await M.pasa(50);
    a.hacer('guardarNota', { receta_id: id, persona: 'JD', tipo: 'nota', texto: 'rica' }); a.hacer('setFavoritas', id, ['JD', 'Alba']); a.hacer('guardarPlan', { fecha: '2026-12-26', momento: 'Cena', receta_id: id, personas: 'JD' });
    a.hacer('guardarReceta', { id, kcal: '77' }); await M.pasa(5000); a.cierra();
    a = new App(M, d); await M.pasa(100); assert.ok(a.lista); assert.strictEqual(a.S.estado().pendientes, 5); const D = a.datos(); assert.ok(D.recetas.some(x => x.nombre === 'Nueva' && String(x.kcal) === '77')); assert.ok(D.notas.some(x => x.texto === 'rica'));
    a.hacer('guardarReceta', { id: D.recetas.find(x => x.nombre === 'Nueva').id, raciones: '3' });
    d.red = 'bien'; await M.pasa(15000); const x = una(M, 'recetas', q => q.nombre === 'Nueva'); assert.strictEqual(x.id, 4); assert.strictEqual(x.kcal, '77'); assert.strictEqual(x.raciones, '3');
    assert.strictEqual(T(M, 'notas').filter(n => n.receta_id === 4).length, 3); assert.strictEqual(una(M, 'plan', p => p.momento === 'Cena').receta_id, 4); iguales(M, [a]);
    await a.hacer('guardarReceta', { id, conservacion: 'con el número viejo' }); await M.pasa(3000); assert.strictEqual(una(M, 'recetas', q => q.id === 4).conservacion, a.ids[id] ? 'con el número viejo' : null); iguales(M, [a]);
  });
  await caso('se cierra la app justo después de guardar: no se pierde', async () => {
    const M = mundo(9), d = { nombre: 'JD', red: 'bien' }; let a = new App(M, d); await M.pasa(2000); d.red = 'corte'; a.hacer('guardarReceta', ...receta('Rápida')); await M.pasa(4); a.cierra();
    d.red = 'bien'; a = new App(M, d); await M.pasa(3000); una(M, 'recetas', r => r.nombre === 'Rápida'); iguales(M, [a]);
  });
  await caso('la respuesta se pierde por el camino: no se crea dos veces', async () => {
    const M = mundo(10), d = { nombre: 'JD', red: 'bien' }, a = new App(M, d); await M.pasa(2000); d.red = 'pierde'; a.red = () => true;
    a.hacer('guardarReceta', ...receta('Perdida')); a.hacer('enviarALista', [{ nombre: 'Sal' }, { nombre: 'comino' }], 'Perdida', 'JD'); await M.pasa(6000); una(M, 'recetas', r => r.nombre === 'Perdida'); d.red = 'bien'; await M.pasa(20000);
    una(M, 'recetas', r => r.nombre === 'Perdida'); assert.strictEqual(M.compra.length, 2); iguales(M, [a]);
  });
  await caso('y si además se cierra la app antes de la respuesta, al abrir coge su número', async () => {
    const M = mundo(11), d = { nombre: 'JD', red: 'bien' }; let a = new App(M, d); await M.pasa(2000); d.red = 'pierde'; a.red = () => true;
    const r = await a.hacer('guardarReceta', ...receta('Cerrada')); await M.pasa(400); a.hacer('guardarNota', { receta_id: r.guardada, persona: 'JD', tipo: 'nota', texto: 'luego' }); await M.pasa(20); a.cierra(); d.red = 'bien';
    a = new App(M, d); await M.pasa(5000); const x = una(M, 'recetas', q => q.nombre === 'Cerrada'); assert.strictEqual(una(M, 'notas', n => n.texto === 'luego').receta_id, x.id); iguales(M, [a]);
  });
  await caso('🛒 a la lista de la compra: con conexión da el recuento; sin ella lo apunta y se añade al volver', async () => {
    const M = mundo(12), a = await nuevo(M, 'JD'); let r = null; a.hacer('enviarALista', [{ nombre: 'Sal' }, { nombre: 'comino', detalle: '1 cda' }], 'Lentejas', 'JD').then(x => { r = x; }); await M.pasa(2000);
    assert.deepStrictEqual(r, { nuevos: 1, reactivados: 1, yaEstaban: 0 }); a.disp.red = 'corte'; r = null; a.hacer('enviarALista', [{ nombre: 'laurel' }], 'Lentejas', 'JD').then(x => { r = x; }); await M.pasa(5000); assert.deepStrictEqual(r, { espera: true });
    assert.strictEqual(M.compra.length, 2); a.disp.red = 'bien'; await M.pasa(15000); assert.strictEqual(M.compra.filter(x => x.nombre === 'laurel').length, 1); iguales(M, [a]);
  });
  await caso('otro borra la receta mientras yo la cambiaba sin conexión: se avisa y no queda nada suelto', async () => {
    const M = mundo(13), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Toñi'); a.disp.red = 'corte'; a.hacer('guardarReceta', { id: 2, nombre: 'Lentejas X' }, [{ ingrediente: 'nuevo' }]); a.hacer('guardarNota', { receta_id: 2, persona: 'JD', tipo: 'nota', texto: 'x' });
    b.hacer('borrarReceta', 2); await M.pasa(3000); a.disp.red = 'bien'; await M.pasa(20000); assert.strictEqual(T(M, 'recetas').length, 2); assert.ok(a.perdidas >= 1); iguales(M, [a, b]);
  });
  await caso('yo borro una receta sin conexión y otro le pone una nota: se borra entera', async () => {
    const M = mundo(14), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Toñi'); a.disp.red = 'corte'; a.hacer('borrarReceta', 2); b.hacer('guardarNota', { receta_id: 2, persona: 'Toñi', tipo: 'nota', texto: 'y' });
    await M.pasa(3000); a.disp.red = 'bien'; await M.pasa(20000); assert.strictEqual(T(M, 'recetas').length, 2); iguales(M, [a, b]);
  });
  await caso('dos marcan la misma favorita y añaden cada uno un grupo y un icono: nada repetido ni perdido', async () => {
    const M = mundo(15), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Toñi');
    a.hacer('setFavoritas', 1, ['JD']); b.hacer('setFavoritas', 1, ['JD', 'Toñi']); a.hacer('setConfig', 'grupos', 'Carnes,Pescados,Sopas,Otra'); b.hacer('setConfig', 'grupos', 'Carnes,Pescados,Arroces,Otra');
    a.hacer('setConfig', 'iconos_grupos', 'Carnes=🥩|Pescados=🐟|Sopas=🍲'); b.hacer('setConfig', 'iconos_grupos', 'Carnes=🥩|Pescados=🐟|Arroces=🍚'); await M.pasa(8000);
    una(M, 'notas', n => n.persona === 'JD'); una(M, 'notas', n => n.persona === 'Toñi'); const g = una(M, 'config', c => c.clave === 'grupos').valor.split(','); assert.deepStrictEqual(g.slice().sort(), ['Arroces', 'Carnes', 'Otra', 'Pescados', 'Sopas']); assert.strictEqual(g[4], 'Otra');
    assert.strictEqual(una(M, 'config', c => c.clave === 'iconos_grupos').valor.split('|').length, 4); iguales(M, [a, b]);
  });
  await caso('aparato nuevo sin conexión y receta que lo usa: queda enlazado con su número', async () => {
    const M = mundo(16), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Toñi'); a.disp.red = 'corte'; const e = await a.hacer('guardarEquipo', { clase: 'aparato', nombre: 'Cosori' }); a.hacer('guardarReceta', { id: 1, equipo: String(e.guardado) }); b.hacer('guardarEquipo', { clase: 'aparato', nombre: 'Batidora' });
    await M.pasa(3000); a.disp.red = 'bien'; await M.pasa(20000); assert.strictEqual(una(M, 'recetas', r => r.id === 1).equipo, String(una(M, 'equipo', x => x.nombre === 'Cosori').id)); iguales(M, [a, b]);
  });
  await caso('el mismo canal añadido por dos a la vez: sale una sola vez', async () => {
    const M = mundo(17), a = await nuevo(M, 'JD'), b = await nuevo(M, 'Toñi'); a.hacer('guardarCanal', { nombre: 'Canal Cocina', url: 'https://y/a' }); b.hacer('guardarCanal', { nombre: 'Canal cocina', url: 'https://y/a' }); await M.pasa(6000);
    assert.strictEqual(M.T.conocimientos_youtube.length, 1); iguales(M, [a, b]);
  });
  await caso('foto sin conexión: se dice claro y no se pierde nada', async () => {
    const M = mundo(18), a = await nuevo(M, 'JD'); a.disp.red = 'corte'; a.hacer('guardarReceta', { id: 1, kcal: '5' }); await M.pasa(1000); let e = null; await a.hacer('subirFoto', 1, 'QUJD', 'image/jpeg', 'principal').catch(x => { e = x; }); assert.ok(/Sin conexión/.test(e && e.message));
    a.disp.red = 'bien'; await M.pasa(15000); await a.hacer('subirFoto', 1, 'QUJD', 'image/jpeg', 'principal'); await M.pasa(2000); assert.ok(/cooking-fotos/.test(una(M, 'recetas', r => r.id === 1).foto)); iguales(M, [a]);
  });
  await caso('el tiempo real se cae sin avisar: la comprobación de cada minuto lo recupera', async () => {
    const M = mundo(19), a = await nuevo(M, 'JD'); a.canales.forEach(c => { c.vivo = false; }); M.pon('cooking_recetas', { id: 90, nombre: 'De Claude' }); await M.pasa(70000); iguales(M, [a]);
  });
  await caso('al volver a la pantalla se pone al día en el acto', async () => {
    const M = mundo(20), a = await nuevo(M, 'JD'); a.canales.forEach(c => { c.vivo = false; }); M.pon('cooking_recetas', { id: 90, nombre: 'De Claude' }); await M.pasa(3000); a.S.volver(60000); await M.pasa(600); iguales(M, [a]);
  });
  await caso('en reposo casi no gasta: una petición por minuto y sin volver a bajar nada', async () => {
    const M = mundo(21), a = await nuevo(M, 'JD'); await M.pasa(5000); const n = M.peticiones; let bajado = 0; const rpc = M.rpc.bind(M); M.rpc = (f, b) => { const r = rpc(f, b); if (f === 'cooking_sync') bajado += Object.keys(r.b.datos).length; return r; };
    await M.pasa(600000); assert.ok(M.peticiones - n <= 11, M.peticiones - n + ' peticiones'); assert.strictEqual(bajado, 0);
  });
  await caso('la base de datos rechaza un cambio: se avisa, se quita y lo demás se guarda', async () => {
    const M = mundo(22), a = await nuevo(M, 'JD'), rpc = M.rpc.bind(M); M.rpc = (f, b) => f === 'cooking_guardar' && JSON.stringify(b).includes('veneno') ? { s: 400, b: { message: 'no' } } : rpc(f, b);
    a.hacer('guardarReceta', { id: 1, kcal: 'veneno' }); a.hacer('guardarReceta', { id: 2, kcal: 'bien' }); await M.pasa(6000); assert.strictEqual(una(M, 'recetas', r => r.id === 2).kcal, 'bien'); assert.strictEqual(a.fallos, 1); a.fallos = 0; iguales(M, [a]);
  });
  }
  /* partidas al azar: 3 móviles, cortes, respuestas perdidas, cierres… Al final todos iguales y sin nada perdido ni repetido */
  let peores = 0, choques = 0;
  await caso(N + ' partidas al azar (desde la ' + S0 + ')', async () => {
    for (let g = S0; g < S0 + N; g++) {
      const M = mundo(g * 7919 + 1), D = ['JD', 'Toñi', 'Alba'].map(nombre => ({ nombre, red: 'bien', desfase: M.entre(-60000, 60000) })); const A = D.map(d => new App(M, d)); await M.pasa(2000);
      const creadas = [], borradas = new Set(), notas = [], planes = [], grupos = [], compra = [], equipos = []; let otros = 0; const malo = e => { if (/ya no está/.test(e.message)) otros++; else throw e; };
      try {
        for (let p = 0; p < 40; p++) {
          const i = M.entre(0, 2), a = A[i], q = M.azar();
          if (!a.lista) { await M.pasa(500); continue; }
          const d = a.datos(), alguna = d.recetas[M.entre(0, d.recetas.length - 1)], y = a.disp.nombre;
          if (q < 0.14) { const n = 'R' + g + '-' + p; creadas.push(n); a.hacer('guardarReceta', ...receta(n)).catch(malo); }
          else if (q < 0.22 && alguna) a.hacer('guardarReceta', { id: alguna.id, [M.azar() < .5 ? 'kcal' : 'raciones']: String(p) }).catch(malo);
          else if (q < 0.30 && alguna) { const L = d.ingredientes.filter(x => String(x.receta_id) === String(alguna.id)); if (M.azar() < .4) L.pop(); L.push({ ingrediente: 'extra ' + p }); a.hacer('guardarReceta', { id: alguna.id, nombre: alguna.nombre, consejos: 'c' + p }, L.map(x => ({ id: x.id, ingrediente: x.ingrediente }))).catch(malo); }
          else if (q < 0.38 && alguna) { const n = 'N' + g + '-' + p; notas.push([n, alguna.nombre]); a.hacer('guardarNota', { receta_id: alguna.id, persona: y, tipo: 'nota', texto: n }).catch(malo); }
          else if (q < 0.44 && alguna) a.hacer('setFavoritas', alguna.id, ['JD', 'Toñi', 'Alba'].filter(() => M.azar() < .5)).catch(malo);
          else if (q < 0.50) { const n = 'P' + g + '-' + p; planes.push(n); a.hacer('guardarPlan', { fecha: '2026-12-27', momento: 'Cena', receta_id: alguna ? alguna.id : '', texto: n, personas: y }).catch(malo); }
          else if (q < 0.53 && d.plan.length) a.hacer('guardarPlan', { id: d.plan[M.entre(0, d.plan.length - 1)].id, nota: 'n' + p }).catch(malo);
          else if (q < 0.57 && alguna) { borradas.add(alguna.nombre); a.hacer('borrarReceta', alguna.id).catch(malo); }
          else if (q < 0.61) { const n = 'G' + p; grupos.push(n); a.hacer('setConfig', 'grupos', d.config.grupos.split(',').filter(x => x !== 'Otra').concat(n, 'Otra').join(',')).catch(malo); }
          else if (q < 0.65 && alguna) { const n = 'E' + g + '-' + p; equipos.push(n); a.hacer('guardarEquipo', { clase: 'aparato', nombre: n }).then(e => a.hacer('guardarReceta', { id: alguna.id, equipo: String(e.guardado) })).catch(malo); }
          else if (q < 0.69) { const n = 'C' + g + '-' + p; compra.push(n); a.hacer('enviarALista', [{ nombre: n }], 'x', y).catch(malo); }
          else if (q < 0.80) { D[i].red = ['bien', 'corte', 'pierde'][M.entre(0, 2)]; if (D[i].red !== 'bien') a.canales.forEach(c => c.cae && c.cae()); }
          else if (q < 0.88) { await M.pasa(M.entre(3, 400)); a.cierra(); await M.pasa(M.entre(0, 300)); A[i] = new App(M, D[i]); }
          else if (q < 0.92) { const id = Math.max(...T(M, 'trucos').map(x => x.id), 0) + 1; M.pon('cooking_trucos', { id, titulo: 'externo ' + p }); }
          else if (q < 0.95) a.canales.forEach(c => { c.vivo = false; });
          await M.pasa(M.azar() < 0.5 ? M.entre(0, 60) : M.entre(100, 2500));
        }
        D.forEach(d => { d.red = 'bien'; }); A.forEach(a => a.S.volver(60000)); await M.pasa(90000);
        iguales(M, A);
        const nombres = T(M, 'recetas').map(r => r.nombre), cuenta = (L, x) => L.filter(y => y === x).length;
        creadas.forEach(n => assert.strictEqual(cuenta(nombres, n), borradas.has(n) ? 0 : 1, 'receta ' + n)); borradas.forEach(n => assert.strictEqual(cuenta(nombres, n), 0, 'borrada ' + n));
        T(M, 'recetas').filter(r => /^R/.test(r.nombre)).forEach(r => { assert.strictEqual(una(M, 'pasos', x => x.receta_id === r.id).texto, 'Paso de ' + r.nombre); T(M, 'ingredientes').filter(x => x.receta_id === r.id && / de R/.test(x.ingrediente)).forEach(x => assert.ok(x.ingrediente.endsWith(' de ' + r.nombre))); });
        notas.forEach(([n, r]) => { if (borradas.has(r)) return; const x = una(M, 'notas', z => z.texto === n); assert.strictEqual(T(M, 'recetas').find(z => z.id === x.receta_id).nombre, r, 'nota en su receta'); });
        const fav = {}; T(M, 'notas').filter(n => n.tipo === 'favorita').forEach(n => { const k = n.receta_id + n.persona; assert.ok(!fav[k], 'favorita repetida'); fav[k] = 1; });
        planes.forEach(n => una(M, 'plan', x => x.texto === n)); compra.forEach(n => assert.strictEqual(M.compra.filter(x => x.nombre === n).length, 1, 'compra ' + n));
        equipos.forEach(n => una(M, 'equipo', x => x.nombre === n)); T(M, 'recetas').forEach(r => String(r.equipo || '').split(',').filter(x => x.trim()).forEach(e => assert.ok(T(M, 'equipo').some(x => x.id === Number(e)), 'aparato que no existe')));
        const G = una(M, 'config', c => c.clave === 'grupos').valor.split(','); grupos.forEach(n => assert.strictEqual(cuenta(G, n), 1, 'grupo ' + n)); assert.strictEqual(M.rechazos || 0, 0, 'rechazos');
      } catch (e) { e.message = 'partida ' + g + ': ' + e.message; peores++; if (peores > 2) throw e; console.log(e.stack.split('\n').slice(0, 7).join('\n')); }
      choques += M.choques;
    }
    assert.strictEqual(peores, 0);
  });
  console.log(ok + ' bien, ' + mal + ' mal · choques resueltos: ' + choques); process.exit(mal ? 1 : 0);
})();

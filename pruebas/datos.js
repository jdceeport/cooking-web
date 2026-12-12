'use strict';
const path = require('path');
const { Hoja } = require(path.join(__dirname, '..', '..', 'cooking', 'pruebas', 'simulador.js'));
function hojasDePrueba() {
  return {
    Recetas: new Hoja('Recetas', [
      ['id', 'nombre', 'descripcion', 'raciones', 't_prep', 't_coc', 't_total', 'dificultad', 'grupos', 'cocina', 'aparatos', 'utensilios', 'presentacion', 'consejos', 'conservacion', 'kcal', 'proteinas', 'nutri_nota', 'foto', 'foto_id', 'fuente', 'creado', 'actualizado', 'por', 'enlaces', 'momentos', 'equipo', 'version'],
      ['1', 'Lubina al horno', 'Jugosa\ncon "comillas"', '2', '15', '35', '50', 'Fácil', 'Pescados,Patatas', 'Mediterránea', 'Horno, Air fryer', 'Fuente\nCuchillo', '', '- truco', '', '450', '38', 'Aprox.', 'https://x/y?id=1&sz=w1600', 'F1', 'Ejemplo', '2026-11-11', '2026-11-11', 'Claude', '', 'Comida, Cena', '', ''],
      ['2', 'Lentejas', '', '4-6', '20', '90', '110', 'Fácil', 'Legumbres', 'Española', '', '', '', '', '', '', '', '', '', '', '', '2026-11-11', '2026-11-12', 'JD', 'a | b', 'Comida', '3, 5', 'Javier Romero'],
      ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
      ['5', 'Tortilla', 'con 0.5 de sal', '3.5', '', '', '', '', 'Huevos', '', '', '', '', '', '', '', '', '', '', '', '', '2026-11-13', '2026-11-13', 'Toñi', '', '', '', '']
    ]),
    Ingredientes: new Hoja('Ingredientes', [
      ['id', 'receta_id', 'bloque', 'cantidad', 'unidad', 'ingrediente', 'nota', 'orden'],
      ['1', '1', 'Para el pescado', '2', 'ud', 'lubinas', 'limpias', '1'],
      ['2', '1', '', '1/2', 'ud', 'limón', '', '2'],
      ['3', '2', '', 'al gusto', '', 'sal', '', '1'],
      ['4', '5', '', '0.25', 'kg', 'patatas', '', '1']
    ]),
    Metodos: new Hoja('Metodos', [['id', 'receta_id', 'metodo', 'temperatura', 'tiempo', 'fuego', 'notas', 'orden'], ['1', '1', 'Horno', '200 °C', '35 min', '', '', '1']]),
    Pasos: new Hoja('Pasos', [['id', 'receta_id', 'metodo', 'orden', 'texto', 'temperatura', 'tiempo', 'fuego', 'foto', 'foto_id'],
      ['1', '1', '', '1', 'Pela las patatas'], ['2', '1', '', '2', 'Mezcla', '180', '10', 'medio', '', ''], ['3', '2', '', '1', 'Remoja']]),
    Fotos: new Hoja('Fotos', [['id', 'receta_id', 'url', 'file_id', 'pie', 'orden'], ['1', '1', 'https://f/1', 'D1', '', '1']]),
    Notas: new Hoja('Notas', [['id', 'receta_id', 'persona', 'tipo', 'texto', 'valoracion', 'fecha'],
      ['2', '1', 'JD', 'favorita', '', '', '2026-11-11'], ['3', '2', 'Alba', 'nota', 'Muy rica', '5', '2026-11-12']]),
    Plan: new Hoja('Plan', [['id', 'fecha', 'momento', 'receta_id', 'texto', 'personas', 'nota', 'por', 'compra'],
      ['1', '2026-11-09', 'Comida', '1', '', 'JD, Toñi', '', 'JD'], ['2', '2026-11-09', 'Cena', '', 'Pizza', 'JD', '', 'JD', 'si']]),
    Trucos: new Hoja('Trucos', [['id', 'titulo', 'texto', 'tema', 'quien', 'donde', 'enlace', 'receta_id', 'por', 'fecha'],
      ['1', 'Pelar ajos', 'Aplasta', 'Básicos', '', '', '', '', 'Claude', '2026-11-11']]),
    Config: new Hoja('Config', [['clave', 'valor'], ['personas', 'JD,Toñi,Alba,Sofía'], ['carpeta_fotos', '1MN7'], ['canales', '{"Javier Romero":"https://y"}']])
    // sin pestaña Equipo (se crea al guardar el primer aparato)
  };
}

module.exports = { hojasDePrueba };

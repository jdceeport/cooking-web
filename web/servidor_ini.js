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

# Cooking (nivel 2)
Web de Cooking que habla directamente con Supabase (proyecto «mis-tareas», tablas cooking_*), sin pasar por Apps Script.
Entran Juan Diego, Toñi, Alba y Sofía con su cuenta de Google (lo decide Supabase con `mt_es_familia()`).

- `index.html`, `servidor.js` y `arranque.js` se generan con `node build.js <carpeta de cooking>` a partir del código de Apps Script.
- Lo propio de la web está en `web/`: `servidor_ini.js` y `servidor_fin.js` (el «servidor» dentro de la página) y `arranque.js` (entrar con Google).
- Fotos nuevas: cajón público `cooking-fotos` de Supabase Storage. Las antiguas siguen en Drive.
- Pruebas: `node pruebas/probar-web.js` (comparan la web con la app de Apps Script).

#!/usr/bin/env node
/**
 * next/font 14 revienta ("Cannot read properties of null (reading '1')") cuando Google Fonts sirve
 * el archivo de la fuente con una URL sin extensión. Parche idempotente: si no hay extensión, usa woff2.
 * Se ejecuta en postinstall; nunca falla el install.
 */
const fs = require('fs');
const path = require('path');

try {
  const file = path.join(__dirname, '..', 'node_modules', 'next', 'dist', 'compiled', '@next', 'font', 'dist', 'google', 'loader.js');
  if (!fs.existsSync(file)) process.exit(0);
  const src = fs.readFileSync(file, 'utf8');
  const bad = '/\\.(woff|woff2|eot|ttf|otf)$/.exec(googleFontFileUrl)[1]';
  const good = "(/\\.(woff|woff2|eot|ttf|otf)$/.exec(googleFontFileUrl) || [null, 'woff2'])[1]";
  if (src.includes(good)) {
    console.log('[patch-next-font] ya aplicado');
  } else if (src.includes(bad)) {
    fs.writeFileSync(file, src.replace(bad, good));
    console.log('[patch-next-font] aplicado');
  } else {
    console.log('[patch-next-font] patrón no encontrado, se omite');
  }
} catch (e) {
  console.warn('[patch-next-font] omitido:', e && e.message);
}

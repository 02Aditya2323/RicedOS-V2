// Renders every app icon at several sizes on light and dark backgrounds, for review.
//   node tools/icon-sheet.mjs out.html
import { writeFileSync } from 'node:fs';
import { appIconMarkup, ICON_NAMES, LOGO_MARKUP } from '../src/workspace/appIcons.ts';
import { docMarkup, docVisual, folderMarkup, folderVisual } from '../src/workspace/fileIcons.ts';

let n = 0;
const icon = (name, size) => `<svg width="${size}" height="${size}" viewBox="0 0 64 64">${appIconMarkup(name, `i${n++}`)}</svg>`;
const row = (bg, size) => `<div class="row" style="background:${bg}">${ICON_NAMES.map((name) => `<figure>${icon(name, size)}<figcaption>${name}</figcaption></figure>`).join('')}</div>`;
const FOLDERS = ['/home/user', '/home/user/Downloads', '/home/user/Documents', '/home/user/Pictures', '/home/user/Music', '/home/user/Videos', '/home/user/projects', '/etc', '/tmp', '/proc', '/', '/home/user/site', '/home/user/examples'];
const DOCS = ['notes.txt', 'app.js', 'main.ts', 'tool.py', 'hello.c', 'run.sh', 'config.json', 'README.md', 'report.pdf', 'index.html', 'moon.png', 'clip.mp4', 'song.mp3', 'backup.tar.gz', 'data.db', 'pkg.deb', 'ricedos-agent', 'lib.rs', 'Makefile', 'unknown.xyz'];
const files = (bg, size) => `<div class="row" style="background:${bg}">${FOLDERS.map((p) => `<figure><svg width="${size}" height="${size}" viewBox="0 0 64 64">${folderMarkup(folderVisual(p), `f${n++}`)}</svg><figcaption>${p.split('/').pop() || '/'}</figcaption></figure>`).join('')}${DOCS.map((d) => `<figure><svg width="${size}" height="${size}" viewBox="0 0 64 64">${docMarkup(docVisual(d, { executable: d === 'ricedos-agent' }), `d${n++}`)}</svg><figcaption>${d}</figcaption></figure>`).join('')}</div>`;
writeFileSync(process.argv[2] ?? 'icons.html', `<!doctype html><meta charset="utf-8"><title>RicedOS icons</title>
<style>body{margin:0;font:12px system-ui;color:#c8d3f5;background:#0f1220}.row{display:flex;flex-wrap:wrap;gap:22px;padding:22px 26px}figure{margin:0;display:grid;justify-items:center;gap:6px}figcaption{opacity:.7}.logo{display:flex;gap:18px;align-items:center;padding:18px 26px}</style>
<div class="logo"><svg width="64" height="64" viewBox="0 0 32 32" style="color:#92b6ff">${LOGO_MARKUP}</svg><svg width="22" height="22" viewBox="0 0 32 32" style="color:#e8ecff">${LOGO_MARKUP}</svg></div>
${row('#0f1220', 72)}${files('#151926', 64)}${files('#151926', 18)}${row('url(/wall.jpeg) center/cover', 48)}${row('#e9edf6', 48)}${row('#1a1f33', 28)}`);

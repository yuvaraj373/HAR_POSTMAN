import { readFile, mkdir, writeFile } from 'node:fs/promises';

const [index, styles, har, app] = await Promise.all([
  readFile('index.html', 'utf8'),
  readFile('styles.css', 'utf8'),
  readFile('src/har.js', 'utf8'),
  readFile('src/app.js', 'utf8')
]);

let standalone = index
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'; object-src \'none\'">')
  .replace(/\s*<link rel="stylesheet" href="\.\/styles\.css">/, '')
  .replace('</head>', `<style id="theme">${styles.replace(/<\/style/gi, '<\\/style')}</style>\n</head>`)
  .replace(/\s*<script src="\.\/src\/har\.js"><\/script>/, '')
  .replace(/\s*<script src="\.\/src\/app\.js"><\/script>/, `\n<script id="harConverter">${har.replace(/<\/script/gi, '<\\/script')}</script>\n<script id="logic">${app.replace(/<\/script/gi, '<\\/script')}</script>`);

standalone = standalone.replace(/<html lang="en">/, '<html lang="en">');
await mkdir('dist', { recursive: true });
await Promise.all([
  writeFile('har-to-postman.html', standalone),
  writeFile('dist/har-to-postman.html', standalone)
]);

console.log('Built har-to-postman.html and dist/har-to-postman.html');

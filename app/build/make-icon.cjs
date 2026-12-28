// Generates resources/icon.png, build/icon.ico and the two icons of the website.  Run: npx electron build/make-icon.cjs
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path')
// The same drawing as Logo in src/renderer/src/icons.tsx: a T made of calendar blocks.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3f6df0"/><stop offset="1" stop-color="#1a3a9c"/></linearGradient></defs>
 <rect width="512" height="512" rx="116" fill="url(#lg)"/><rect x="104" y="116" width="304" height="80" rx="26" fill="#fff"/><rect x="216" y="220" width="80" height="178" rx="26" fill="#fff"/><rect x="320" y="220" width="88" height="80" rx="26" fill="#7fe0ae"/></svg>`
const SIZES = [16, 24, 32, 48, 64, 128, 256]
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false }); await w.loadURL('data:text/html,<body></body>')
  // each size is drawn on its own, so the small ones stay sharp
  const draw = n => w.webContents.executeJavaScript(`new Promise((ok, no) => { const i = new Image(); i.onerror = () => no(new Error('svg')); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${n}; c.getContext('2d').drawImage(i, 0, 0, ${n}, ${n}); ok(c.toDataURL('image/png')) }; i.src = ${JSON.stringify('data:image/svg+xml,' + encodeURIComponent(svg.replace('<svg ', '<svg width="512" height="512" ')))} })`).then(u => Buffer.from(u.split(',')[1], 'base64'))
  const pngs = []; for (const n of SIZES) pngs.push(await draw(n))
  fs.mkdirSync('resources', { recursive: true })
  fs.writeFileSync('resources/icon.png', pngs[SIZES.indexOf(256)])
  for (const [f, n] of [['logo-192.png', 192], ['logo-512.png', 512], ['icon.png', 192]]) fs.writeFileSync('src/web/public/' + f, await draw(n))      // icon.png: old bookmarks
  fs.writeFileSync('src/web/public/logo.svg', svg)
  // ICO container with PNG-compressed images
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4)
  let off = 6 + 16 * SIZES.length; const dir = [], data = []
  SIZES.forEach((s, i) => { const e = Buffer.alloc(16); e[0] = s === 256 ? 0 : s; e[1] = s === 256 ? 0 : s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6)
    e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(off, 12); off += pngs[i].length; dir.push(e); data.push(pngs[i]) })
  for (const f of ['build/icon.ico', 'src/web/public/favicon.ico']) fs.writeFileSync(f, Buffer.concat([head, ...dir, ...data]))
  console.log('ICON OK'); app.quit()
}).catch(e => { console.error(e); app.exit(1) })

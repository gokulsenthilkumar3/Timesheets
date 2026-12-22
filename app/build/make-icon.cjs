// Generates resources/icon.png and build/icon.ico.  Run: npx electron build/make-icon.cjs
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path')
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
 <rect x="40" y="40" width="944" height="944" rx="230" fill="#181e2c" stroke="#4f9cf9" stroke-width="34"/>
 <circle cx="512" cy="522" r="330" fill="none" stroke="#e6e8ee" stroke-width="48"/>
 <rect x="484" y="282" width="56" height="270" rx="28" fill="#e6e8ee"/>
 <rect x="492" y="494" width="220" height="56" rx="28" fill="#4f9cf9"/>
 <circle cx="512" cy="522" r="44" fill="#3ecf8e"/>
 <rect x="478" y="110" width="68" height="80" rx="24" fill="#e6e8ee"/></svg>`
const SIZES = [16, 24, 32, 48, 64, 128, 256]
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 256, height: 256, transparent: true, frame: false, webPreferences: { offscreen: true } })
  await w.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;background:transparent">${svg.replace('<svg ', '<svg width="256" height="256" ')}</body>`))
  await new Promise(r => setTimeout(r, 400))
  const big = (await w.webContents.capturePage({ x: 0, y: 0, width: 256, height: 256 }))
  const pngs = SIZES.map(s => big.resize({ width: s, height: s, quality: 'best' }).toPNG())
  fs.mkdirSync('resources', { recursive: true })
  fs.writeFileSync('resources/icon.png', pngs[SIZES.indexOf(256)])
  // ICO container with PNG-compressed images
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4)
  let off = 6 + 16 * SIZES.length; const dir = [], data = []
  SIZES.forEach((s, i) => { const e = Buffer.alloc(16); e[0] = s === 256 ? 0 : s; e[1] = s === 256 ? 0 : s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6)
    e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(off, 12); off += pngs[i].length; dir.push(e); data.push(pngs[i]) })
  fs.writeFileSync('build/icon.ico', Buffer.concat([head, ...dir, ...data]))
  console.log('ICON OK'); app.quit()
})

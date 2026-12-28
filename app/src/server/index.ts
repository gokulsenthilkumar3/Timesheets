import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { createApp } from './app'

/**
 * Settings (environment): PORT (4820), TIMESHEETS_DATA (folder), TIMESHEETS_HTTPS=1 (behind an https proxy),
 * TIMESHEETS_SETUP_CODE (creates the first account remotely), TIMESHEETS_OPEN_SIGNUP=1 (anyone may register).
 * `--lan` also listens on the local network, to try it on a phone at home.
 */
const env = process.env, lan = process.argv.includes('--lan'), https = env.TIMESHEETS_HTTPS === '1'
const port = Number(env.PORT ?? 4820), host = lan || https ? '0.0.0.0' : '127.0.0.1'
const dataDir = env.TIMESHEETS_DATA || join(homedir(), 'TimesheetsServer'), webDir = join(import.meta.dirname, '../web')
if (!existsSync(join(webDir, 'index.html'))) { console.error('The website is not built yet. Run: npm run web:build'); process.exit(1) }
const setupCode = env.TIMESHEETS_SETUP_CODE || (lan ? String(randomInt(100_000, 1_000_000)) : undefined)

const { server, close } = createApp({ dataDir, webDir, https, proxy: https, openSignup: env.TIMESHEETS_OPEN_SIGNUP === '1', setupCode })
server.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another number.` : e); process.exit(1) })
server.listen(port, host, () => {
  console.log(`Timesheets is running:  http://localhost:${port}\nData folder:            ${dataDir}`)
  if (lan) {
    for (const a of Object.values(networkInterfaces()).flat()) if (a?.family === 'IPv4' && !a.internal) console.log(`On your phone (same Wi-Fi): http://${a.address}:${port}`)
    console.log(`Setup code for a first account made on another device: ${setupCode}\nThe home network connection is not encrypted. Use --lan only on a network you trust.`)
  }
})
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { close().then(() => process.exit(0)) })

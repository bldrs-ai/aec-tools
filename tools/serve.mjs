// Serves dist/ for local use and the E2E run. PORT defaults to 8090.
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const dist = path.resolve(fileURLToPath(import.meta.url), '../../dist')
const port = Number(process.env.PORT) || 8090

Bun.serve({
  port,
  async fetch(request) {
    let pathname = decodeURIComponent(new URL(request.url).pathname)
    if (pathname.endsWith('/')) {
      pathname += 'index.html'
    }
    const file = path.join(dist, pathname)
    if (!file.startsWith(dist)) {
      return new Response('Not found', {status: 404})
    }
    const body = Bun.file(file)
    return (await body.exists()) ? new Response(body) : new Response('Not found', {status: 404})
  },
})
console.log(`http://localhost:${port}/`)

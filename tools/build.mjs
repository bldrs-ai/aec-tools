// Builds every app under apps/ into dist/<app>/, plus dist/apps.json (the
// manifests, for a host to list) and dist/index.html (the same list for a
// person). An app is a directory with an app.json, an index.html and a
// src/main.js; its id is the directory's name.
import {cp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const appsDir = path.join(root, 'apps')
const dist = path.join(root, 'dist')

await rm(dist, {recursive: true, force: true})
await mkdir(dist, {recursive: true})

const manifests = []
for (const id of (await readdir(appsDir)).sort()) {
  const appDir = path.join(appsDir, id)
  let manifest
  try {
    manifest = JSON.parse(await readFile(path.join(appDir, 'app.json'), 'utf8'))
  } catch {
    continue // not an app
  }
  const out = path.join(dist, id)
  const result = await Bun.build({
    entrypoints: [path.join(appDir, 'src', 'main.js')],
    outdir: out,
    minify: true,
    sourcemap: 'linked',
  })
  if (!result.success) {
    console.error(result.logs.join('\n'))
    process.exit(1)
  }
  await cp(path.join(appDir, manifest.entry), path.join(out, manifest.entry))
  manifests.push({id, ...manifest})
  console.log(`built ${id}`)
}

await writeFile(path.join(dist, 'apps.json'), `${JSON.stringify(manifests, null, 2)}\n`)
const escape = (text) => text.replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]))
const items = manifests.map((m) =>
  `    <li><a href="./${m.id}/${m.entry === 'index.html' ? '' : m.entry}">${escape(m.name)}</a>: ${escape(m.description)}</li>`)
await writeFile(path.join(dist, 'index.html'), `<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>AEC tools</title></head>
<body style="font: 16px/1.5 system-ui, sans-serif; margin: 2em">
  <h1>AEC tools</h1>
  <ul>
${items.join('\n')}
  </ul>
</body>
</html>
`)

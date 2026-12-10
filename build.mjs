import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'

await mkdir('lib', { recursive: true })

await build({
  entryPoints: ['client/src/index.jsx'],
  // NOTE: the package ships a hand-written lib/client.js, so this build is optional.
  outfile: 'lib/client.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome110',
  jsx: 'automatic',
  external: ['react', 'react-dom'],
  minify: false,
  sourcemap: false,
  logLevel: 'info',
})

console.log('built lib/client.js')

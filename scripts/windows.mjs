// Build a clean portable directory. The official Windows x64 Node distribution
// is provided separately to keep third-party binaries and local data out of Git.
import { build } from 'esbuild'
import {
  readFileSync as read,
  writeFileSync as write,
  cpSync,
  readdirSync,
  mkdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
const [runtime, output] = process.argv.slice(2)
if (!runtime || !output)
  throw Error('Usage: node scripts/windows.mjs <node-v24.22.3-win-x64> <new-directory>')
const digest = createHash('sha256')
  .update(read(join(runtime, 'node.exe')))
  .digest('hex')
if (digest !== '86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6')
  throw Error('Expected official Node v24.22.3 win-x64/node.exe')
mkdirSync(output)
const at = (file) => join(output, file)
const bundle = await build({
  entryPoints: ['server/desktop.js'],
  platform: 'node',
  target: 'node24',
  bundle: true,
  format: 'cjs',
  outfile: at('desktop.cjs'),
  metafile: true,
})
cpSync('dist', at('dist'), { recursive: true })
cpSync('LICENSE', at('LICENSE.txt'))
cpSync('public/orders-template.csv', at('订单导入模板.csv'))
write(
  at('货叮咚客服问题.txt'),
  '\uFEFF' + read('docs/huodingdong-support.txt', 'utf8').replace(/\r?\n/g, '\r\n'),
)
cpSync(join(runtime, 'node.exe'), at('node.exe'))
cpSync(join(runtime, 'LICENSE'), at('NODE-LICENSE.txt'))
const launcher = (args) =>
  [
    '@echo off',
    'setlocal',
    'chcp 65001 >nul',
    'cd /d "%~dp0" || (pause & exit /b 1)',
    '"%~dp0node.exe" "%~dp0desktop.cjs"' + args,
    'if errorlevel 1 pause',
    '',
  ].join('\r\n')
write(at('Start.cmd'), launcher(''))
write(at('Manual.cmd'), launcher(' --manual'))
write(at('README.txt'), '\uFEFF' + read('docs/windows.md', 'utf8').replace(/\r?\n/g, '\r\n'))
const packages = new Set([
  'node_modules/react',
  'node_modules/react-dom',
  'node_modules/lucide-react',
  'node_modules/scheduler',
])
for (const file of Object.keys(bundle.metafile.inputs)) {
  const folder = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1]
  if (folder) packages.add(folder)
}
const notices = []
for (const folder of [...packages].sort()) {
  const pkg = JSON.parse(read(join(folder, 'package.json')))
  const licenses = readdirSync(folder).filter((s) => /^licen[cs]e/i.test(s))
  notices.push(pkg.name + ' ' + pkg.version + ' (' + pkg.license + ')')
  if (licenses.length) for (const name of licenses) notices.push(read(join(folder, name), 'utf8'))
  else {
    if (pkg.license !== 'MIT') throw Error('Review license for ' + folder)
    const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
    if (!author) throw Error('Review attribution for ' + folder)
    notices.push(
      'Copyright (c) ' +
        author +
        ' and contributors\n\n' +
        read('LICENSE', 'utf8').split('\n').slice(4).join('\n'),
    )
  }
}
write(at('THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'))

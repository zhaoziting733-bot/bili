const fs = require('fs')
const path = require('path')
const os = require('os')
const assert = require('assert').strict
const { spawn } = require('child_process')
const { once } = require('events')
const { setTimeout: wait } = require('timers/promises')
const root = path.resolve(process.argv[2])
const legacy = path.resolve(process.argv[3])
const baseline = process.argv.includes('--baseline')
const debug = process.argv.includes('--debug')
const marker = 'cannot emit the initial bundle'
const config = [
  'let first = true',
  'module.exports = {',
  '  plugins: { commonjs: false, babel: false, postcss: false, "node-resolve": false },',
  '  extendRollupConfig(config) {',
  '    config.inputConfig.plugins.unshift({',
  '      name: "one-time-output-failure",',
  '      generateBundle() {',
  '        if (first) {',
  '          first = false',
  '          console.error("fixture reached generateBundle")',
  '          throw new Error("' + marker + '")',
  '        }',
  '      }',
  '    })',
  '    return config',
  '  }',
  '}'
].join('\n')

async function run(rollup, fatal, quiet = false) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-184-'))
  const version = JSON.parse(fs.readFileSync(path.join(rollup, 'package.json'))).version
  const entry = path.join(tmp, 'entry.js')
  const output = path.join(tmp, 'dist')
  fs.cpSync(path.join(root, 'lib'), path.join(tmp, 'lib'), { recursive: true })
  fs.mkdirSync(path.join(tmp, 'node_modules'))
  fs.symlinkSync(rollup, path.join(tmp, 'node_modules', 'rollup'), 'dir')
  fs.copyFileSync(path.join(root, 'package.json'), path.join(tmp, 'package.json'))
  fs.writeFileSync(path.join(tmp, 'bili.config.js'), config)
  fs.writeFileSync(entry, 'export default "first-source"\n')
  const child = spawn(process.execPath, ['lib/cli.js', 'entry.js', '--watch', ...(quiet ? ['--quiet'] : [])], {
    cwd: tmp,
    env: { ...process.env, NODE_PATH: path.join(root, 'node_modules'), CI: 'true', DISABLE_V8_COMPILE_CACHE: '1', FORCE_COLOR: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let log = ''
  for (const s of [child.stdout, child.stderr]) s.on('data', part => { log += part })
  const closed = once(child, 'close')
  const running = () => child.exitCode === null && child.signalCode === null
  async function expectWithin(test, ms) {
    const end = Date.now() + ms
    while (!test() && running() && Date.now() < end) await wait(25)
    return Boolean(test())
  }
  try {
    assert.ok(await expectWithin(() => log.includes('fixture reached generateBundle'), 6500), 'output hook did not execute')
    if (fatal) {
      const stopped = await expectWithin(() => !running(), 1800)
      if (stopped) await closed
      const reported = log.includes(marker)
      console.log('rollup', version, 'initial failure, quiet =', quiet, 'message =', reported, 'exit =', stopped ? child.exitCode : 'still watching')
      assert.equal(stopped, !baseline)
      assert.equal(reported, !baseline && !quiet)
      if (stopped) assert.equal(child.exitCode, 1)
    } else {
      assert.ok(await expectWithin(() => log.includes(marker), 1500), 'recoverable failure not reported')
      assert.ok(running())
      fs.writeFileSync(entry, 'export default "recovered-after-edit"\n')
      const recovered = await expectWithin(() =>
        fs.existsSync(output) && fs.readdirSync(output).some(file =>
          file.endsWith('.js') && fs.readFileSync(path.join(output, file), 'utf8').includes('recovered-after-edit')
        ), 6500)
      console.log('rollup', version, 'recoverable failure reported, edit rebuilt =', recovered, 'still watching =', running())
      assert.ok(recovered && running())
    }
  } catch (err) {
    console.error(log.split(tmp).join('<fixture>').slice(-1300))
    throw err
  } finally {
    if (debug) console.error(log.split(tmp).join('<fixture>').slice(-600))
    if (running()) child.kill('SIGTERM')
    await closed
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

async function main() {
  await run(legacy, true)
  if (!baseline) await run(legacy, true, true)
  await run(path.join(root, 'node_modules/rollup'), false)
}

main().catch(err => { console.error(err.message); process.exitCode = 1 })

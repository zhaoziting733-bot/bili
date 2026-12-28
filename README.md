# Watch mode regression for Bili #184

The [original report](https://github.com/egoist/bili/issues/184) references a revision with [Rollup 1.1.2](https://github.com/egoist/bili/blob/d46aeb6d0b4c31e0ba6e73155d7667e4fe2678fd/yarn.lock). The [current base](https://github.com/egoist/bili/tree/843a77ba327238cefe120d5a2f695b554c83a761) pins 2.18.1. This check runs the same compiled Bili CLI against both. Only the copy inside the temporary test fixture uses the historical Rollup. The supported dependency range stays unchanged.

The test plugin throws once during output generation, after Rollup has started tracking a real entry file. It never fabricates a watcher event. With the older Rollup, the original CLI left the process alive without reporting the failure. The patch reports the message, closes the watcher and returns status 1. Quiet mode still returns 1. With 2.18.1, the CLI reports an ordinary error. The test edits the entry file, waits for that edit to appear in a real output bundle, then stops its own child process.

## Reproduce

Use Node 16.20.2 and Yarn 1.22.22. Prepare a clean base checkout and a checkout containing the patch. In each, install the locked dependencies with `yarn install --frozen-lockfile --ignore-scripts --ignore-engines` and run `yarn types` to build the CLI. To reproduce the Jest suites as well, install the locked dependencies in `test/fixtures` using the same flags and run `yarn jest --runInBand` at the project root.

From the directory containing this script, set BASE and PATCHED to those checkout paths, then run

```sh
npm install --prefix ./legacy --ignore-scripts --no-save --no-audit --no-fund rollup@1.1.2
node check.cjs "$BASE" ./legacy/node_modules/rollup --baseline
node check.cjs "$PATCHED" ./legacy/node_modules/rollup
```

[Before](before.log) and [after](after.log) show the actual observation for each child. The baseline command asserts the old failure. The watchdog allows 1.8 seconds for exit after the output hook is reached. It allows up to 6.5 seconds for initial startup and rebuilding. The run used a macOS host, isolated dependency directories and the project's locked compiler, test, plugin and runtime dependencies. Release, documentation and Git hook tooling was omitted.

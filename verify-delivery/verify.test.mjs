import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./verify.mjs', import.meta.url));
function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'delivery-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd, env, encoding: 'utf8'});
  const write = source => writeFileSync(join(cwd, 'test.cjs'), source);
  const writeImpl = source => writeFileSync(join(cwd, 'impl.cjs'), source);
  const proof = () => JSON.parse(readFileSync(join(cwd, 'proof.json'), 'utf8'));
  return {run, write, writeImpl, proof, cwd};
}

test('same failing case must actually pass on replay, including after a regression', t => {
  const {run, write, writeImpl, proof} = setup(t);
  const args = ['proof.json', 'mobile route', '--', process.execPath, '--test', '--test-reporter=tap', 'test.cjs'];
  write("require('node:test')('mobile route', () => require('node:assert/strict').equal(require('./impl.cjs'), 1))");
  writeImpl('module.exports = 0;');
  assert.equal(run('after', ...args).status, 2);
  const red = run('before', ...args);
  assert.equal(red.status, 0, red.stderr);
  assert.equal(proof().state, 'REPRODUCED');
  assert.equal(run('after', ...args, 'other.cjs').status, 2);
  assert.equal(run('after', ...args).status, 1);
  // Weakening the test file itself must be blocked unless --allow-test-edit is explicit
  write("require('node:test')('mobile route', () => require('node:assert/strict').equal(1, 1))");
  const weakened = run('after', ...args);
  assert.equal(weakened.status, 2);
  assert.match(weakened.stderr, /测试文件在复现后被修改/);
  // Restore original test and fix implementation -> passes cleanly
  write("require('node:test')('mobile route', () => require('node:assert/strict').equal(require('./impl.cjs'), 1))");
  writeImpl('module.exports = 1;');
  assert.equal(run('after', ...args).status, 0);
  assert.equal(proof().state, 'VERIFIED');
  writeImpl('module.exports = 0;');
  assert.equal(run('after', ...args).status, 1);
  assert.equal(proof().state, 'FAILED');
});

test('zero tests, skips, similarly named tests, mixed failures and wrong baseline cannot pass', t => {
  const {run, write} = setup(t);
  const args = ['cart', '--', process.execPath, 'test.cjs'];
  for (const line of ['# tests 0', 'ok 1 - cart # SKIP', 'ok 1 - cart detail', 'not ok 1 - cart', 'cart PASSED extra', '']) {
    write('console.log(' + JSON.stringify(line) + ')');
    assert.equal(run('check', ...args).status, 1, line);
  }
  write("console.log('PASS cart'); process.exit(1)");
  assert.equal(run('check', ...args).status, 1);
  assert.equal(run('before', 'proof.json', ...args).status, 1);
  write("console.log('tests/test_cli.py::test_cart PASSED   [ 50%]')");
  assert.equal(run('check','tests/test_cli.py::test_cart', ...args.slice(1)).status, 0);
  assert.equal(run('check','cart','--','missing-delivery-tool').status, 2);
});

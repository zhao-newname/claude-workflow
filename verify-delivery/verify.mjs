#!/usr/bin/env node
// Run a named local assertion. Never execute a command taken from a receipt.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util';

function snapshotCommandFiles(cwd, command) {
  const files = {};
  for (const arg of command.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    const candidate = path.resolve(cwd, arg);
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        const rel = path.relative(cwd, candidate) || path.basename(candidate);
        files[rel] = createHash('sha256').update(readFileSync(candidate)).digest('hex');
      }
    } catch {
      // Ignore unreadable or non-file tokens
    }
  }
  return files;
}

function resultFor(stdout, name) {
  const results = [];
  for (const raw of stripVTControlCharacters(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    const tap = /^(not ok|ok) \d+ - (.+)$/.exec(line);
    const pytest = /^(.+?)\s+(PASSED|FAILED)(?:\s+\[\s*\d+%\])?$/.exec(line);
    if (tap && tap[2] === name) results.push(tap[1] === 'ok');
    if (pytest && pytest[1] === name) results.push(pytest[2] === 'PASSED');
    if (line === 'PASS ' + name || line === 'FAIL ' + name) results.push(line.startsWith('PASS '));
  }
  return results.length === 1 ? results[0] : null;
}

function main(args) {
  const mode = args.shift();
  const file = mode === 'check' ? null : args.shift();
  let allowTestEdit = false;
  if (mode === 'after' && args[0] === '--allow-test-edit') {
    allowTestEdit = true;
    args.shift();
  }
  const name = args.shift();
  if (!['before', 'after', 'check'].includes(mode) || !name?.trim() ||
      args.shift() !== '--' || !args.length) {
    throw new Error('verify.mjs <before PATH|after PATH [--allow-test-edit]|check> CASE -- PROGRAM [ARGS...]');
  }
  const target = { cwd: process.cwd(), name, command: args };
  const fileHashes = snapshotCommandFiles(target.cwd, args);
  let proof;
  if (mode === 'after') {
    proof = JSON.parse(readFileSync(file, 'utf8'));
    if (!isDeepStrictEqual(target, proof.target) || proof.before?.matched !== false ||
        proof.before.exit !== 1) throw new Error('缺少同目录、同命令、同名用例的失败记录');
    if (!allowTestEdit && proof.fileHashes && !isDeepStrictEqual(fileHashes, proof.fileHashes)) {
      throw new Error('目标测试文件在复现后被修改，禁止通过放松断言变绿（确需修改测试请重新跑 before 或显式传 --allow-test-edit）');
    }
    proof.state = 'RUNNING';
    delete proof.after;
    writeFileSync(file, JSON.stringify(proof));
  }
  const run = spawnSync(args[0], args.slice(1), {
    encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore','pipe','pipe'],
  });
  if (run.error || run.signal) throw run.error || new Error('进程被中断 ' + run.signal);
  const matched = resultFor(run.stdout, name);
  const entry = { at: new Date().toISOString(), exit: run.status, matched };
  const red = mode === 'before';
  const success = red ? matched === false && run.status === 1 : matched === true && run.status === 0;
  const state = success ? (red ? 'REPRODUCED' : 'VERIFIED') : 'FAILED';
  if (mode === 'after') {
    writeFileSync(file, JSON.stringify({ ...proof, state, after: entry }, null, 2));
  } else if (red && success) {
    writeFileSync(file, JSON.stringify({ target, fileHashes, state, before: entry }, null, 2), { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify({state, name, ...entry}));
  if (!success) {
    if (matched === null) console.error('未找到唯一的目标用例结果，检查用例名、跳过标记及输出格式。');
    // Diagnostics go to the caller only, never into the evidence file.
    console.error((run.stdout + run.stderr).slice(-3000));
  }
  return success ? 0 : 1;
}
try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHECKER = path.join(__dirname, 'check-contract.mjs');

function runCheck(args, input) {
  return spawnSync(process.execPath, [CHECKER, ...args], {
    encoding: 'utf8',
    input,
  });
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-gate-test-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('valid minimal contract with real evidence passes', () => {
  withTempDir((dir) => {
    fs.writeFileSync(path.join(dir, 'src.js'), 'line1\nline2\nexport const ok = true;\n');
    const taskPath = path.join(dir, 'approved-task.json');
    fs.writeFileSync(
      taskPath,
      JSON.stringify({
        id: 'demo-20261227',
        requirements: '当用户提交空表单时返回 400 并显示中文提示；不得修改数据库结构。',
        allowedPaths: ['src.js'],
        forbiddenScope: ['不改支付链路'],
        requiredInputs: [
          {
            name: '表单提交载荷',
            producer: 'POST /api/submit',
            kind: 'writable',
            evidence: 'src.js:3',
            hardGate: true,
          },
        ],
        exitState: 'IN_PROGRESS',
        replanCount: 0,
      })
    );

    const res = runCheck(['task', taskPath, '--root', dir]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /PASS/);
  });
});

test('blocks fastmoss-style unreachable hard gate (review_only & missing producer)', () => {
  withTempDir((dir) => {
    const taskPath = path.join(dir, 'approved-task.json');
    fs.writeFileSync(
      taskPath,
      JSON.stringify({
        id: 'fastmoss-auto-gate',
        requirements: '自动门禁校验包装尺寸后导出妙手草稿；缺尺寸不导出。',
        allowedPaths: ['src/auto_gate.py'],
        forbiddenScope: ['不补假数据'],
        requiredInputs: [
          {
            name: 'dimensions_cm',
            producer: 'none',
            kind: 'review_only',
            evidence: '',
            hardGate: true,
          },
        ],
      })
    );

    const res = runCheck(['task', taskPath, '--root', dir]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /unreachable_hard_gate/);
    assert.match(res.stderr, /missing_producer/);
    assert.match(res.stderr, /missing_evidence/);
  });
});

test('blocks vague prose in requirements', () => {
  withTempDir((dir) => {
    const taskPath = path.join(dir, 'approved-task.json');
    fs.writeFileSync(
      taskPath,
      JSON.stringify({
        id: 'vague-task',
        requirements: '优化一下页面让体验好一点，更流畅',
        allowedPaths: ['app.js'],
        forbiddenScope: ['不改后端'],
      })
    );

    const res = runCheck(['task', taskPath, '--root', dir]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /vague_requirement/);
  });
});

test('blocks missing evidence file and out-of-range line number', () => {
  withTempDir((dir) => {
    fs.writeFileSync(path.join(dir, 'a.js'), 'only one line');
    const taskPath = path.join(dir, 'approved-task.json');
    fs.writeFileSync(
      taskPath,
      JSON.stringify({
        id: 'bad-evidence',
        requirements: '校验输入并返回明确错误码。',
        allowedPaths: ['a.js'],
        forbiddenScope: ['不改配置'],
        requiredInputs: [
          { name: 'f1', producer: 'cli', evidence: 'missing.js:1', hardGate: true },
          { name: 'f2', producer: 'cli', evidence: 'a.js:99', hardGate: true },
        ],
      })
    );

    const res = runCheck(['task', taskPath, '--root', dir]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /evidence_file_missing/);
    assert.match(res.stderr, /evidence_line_out_of_range/);
  });
});

test('enforces three-state exit invariants and replan limit', () => {
  withTempDir((dir) => {
    const blockedPath = path.join(dir, 'blocked.json');
    fs.writeFileSync(
      blockedPath,
      JSON.stringify({
        id: 'blocked-task',
        requirements: '等待外部字段确认后再继续导出。',
        allowedPaths: ['src/export.js'],
        forbiddenScope: ['不伪造数据'],
        exitState: 'BLOCKED_ON_HUMAN',
      })
    );
    const bRes = runCheck(['task', blockedPath, '--root', dir]);
    assert.equal(bRes.status, 1);
    assert.match(bRes.stderr, /missing_ownerAction/);
    assert.match(bRes.stderr, /missing_verifyCheck/);

    const unreachablePath = path.join(dir, 'unreachable.json');
    fs.writeFileSync(
      unreachablePath,
      JSON.stringify({
        id: 'unreachable-task',
        requirements: '自动门禁校验尺寸后导出。',
        allowedPaths: ['src/gate.js'],
        forbiddenScope: ['不放松门禁'],
        exitState: 'UNREACHABLE',
        breakpoint: '图搜无尺寸，导入表拒收尺寸列',
        replanCount: 2,
      })
    );
    const uRes = runCheck(['task', unreachablePath, '--root', dir]);
    assert.equal(uRes.status, 1);
    assert.match(uRes.stderr, /replan_limit_exceeded/);
  });
});

test('validates APPROVE and REJECT receipts strictly', () => {
  const okApprove = runCheck(['receipt', '-', '--format-only'], 'APPROVE\n无额外阻断项\n');
  assert.equal(okApprove.status, 0, okApprove.stderr);

  const missingProvenance = runCheck(['receipt', '-'], 'APPROVE\n无额外阻断项\n');
  assert.equal(missingProvenance.status, 1);
  assert.match(missingProvenance.stderr, /missing_author/);
  assert.match(missingProvenance.stderr, /missing_reviewer/);
  assert.match(missingProvenance.stderr, /missing_review_source/);

  const okReject = runCheck(
    ['receipt', '-'],
    'REJECT\n- dimensions_cm 无合法生产者，会导致 0 放行\n'
  );
  assert.equal(okReject.status, 0, okReject.stderr);

  const badHeader = runCheck(['receipt', '-'], '总体不错，建议通过\n');
  assert.equal(badHeader.status, 1);
  assert.match(badHeader.stderr, /invalid_header/);

  const tooLong = runCheck(
    ['receipt', '-'],
    'REJECT\n- 1\n- 2\n- 3\n- 4\n- 5\n- 6\n'
  );
  assert.equal(tooLong.status, 1);
  assert.match(tooLong.stderr, /receipt_too_long/);
  assert.match(tooLong.stderr, /reject_too_many_items/);
});

test('blocks self-signed or unsourced APPROVE when --author is set', () => {
  const selfSigned = runCheck(
    ['receipt', '-', '--author', 'antigravity', '--reviewer', 'antigravity', '--source', 't3-thread://x'],
    'APPROVE\n'
  );
  assert.equal(selfSigned.status, 1);
  assert.match(selfSigned.stderr, /self_review_forbidden/);

  const noSource = runCheck(
    ['receipt', '-', '--author', 'antigravity', '--reviewer', 'codex'],
    'APPROVE\n'
  );
  assert.equal(noSource.status, 1);
  assert.match(noSource.stderr, /missing_review_source/);

  const emptyAuthor = runCheck(
    ['receipt', '-', '--author', '', '--reviewer', 'codex', '--source', 't3-thread://ok'],
    'APPROVE\n'
  );
  assert.equal(emptyAuthor.status, 2);
  assert.match(emptyAuthor.stderr, /--author/);

  const validCrossProvider = runCheck(
    ['receipt', '-', '--author', 'antigravity', '--reviewer', 'codex', '--source', 't3-thread://ok'],
    'APPROVE\n'
  );
  assert.equal(validCrossProvider.status, 0, validCrossProvider.stderr);
});

test('pre-commit hook checks staged blob, catches renames, and blocks out-of-scope staged files', () => {
  const installer = path.join(__dirname, 'install.mjs');
  withTempDir((dir) => {
    const repo = path.join(dir, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });

    const installRes = spawnSync(process.execPath, [installer, '--git-hook', repo], { encoding: 'utf8' });
    assert.equal(installRes.status, 0, installRes.stderr);

    // 1. Stage invalid contract, fix only in working tree -> commit MUST fail
    const taskPath = path.join(repo, 'approved-task.json');
    fs.writeFileSync(taskPath, JSON.stringify({ id: 't1', requirements: '优化一下体验好', allowedPaths: ['ok.js'] }));
    execFileSync('git', ['add', 'approved-task.json'], { cwd: repo });
    fs.writeFileSync(
      taskPath,
      JSON.stringify({ id: 't1', requirements: '提交空表单返回 400。', allowedPaths: ['ok.js'], forbiddenScope: ['不改支付'] })
    );
    const badCommit = spawnSync('git', ['commit', '-m', 'should fail'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(badCommit.status, 0);
    assert.match(badCommit.stderr, /vague_requirement/);

    // 2. Rename bad.json -> approved-task.json -> commit MUST fail (ACMR)
    execFileSync('git', ['reset', 'HEAD', '--', 'approved-task.json'], { cwd: repo });
    fs.renameSync(taskPath, path.join(repo, 'draft.json'));
    fs.writeFileSync(path.join(repo, 'draft.json'), JSON.stringify({ id: 't2', requirements: '优化一下', allowedPaths: ['ok.js'] }));
    execFileSync('git', ['add', 'draft.json'], { cwd: repo });
    execFileSync('git', ['commit', '--no-verify', '-m', 'seed draft'], { cwd: repo });
    execFileSync('git', ['mv', 'draft.json', 'approved-task.json'], { cwd: repo });
    const renameCommit = spawnSync('git', ['commit', '-m', 'should block rename'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(renameCommit.status, 0);
    assert.match(renameCommit.stderr, /vague_requirement/);

    // 3. Valid contract + out-of-scope staged file -> commit MUST fail
    fs.writeFileSync(
      path.join(repo, 'approved-task.json'),
      JSON.stringify({ id: 't3', requirements: '提交空表单返回 400。', allowedPaths: ['ok.js', 'draft.json'], forbiddenScope: ['不改 src/'] })
    );
    fs.writeFileSync(path.join(repo, 'outside.js'), 'export const x = 1;\n');
    execFileSync('git', ['add', 'approved-task.json', 'outside.js'], { cwd: repo });
    const scopeCommit = spawnSync('git', ['commit', '-m', 'should block scope'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(scopeCommit.status, 0);
    assert.match(scopeCommit.stderr, /staged_outside_allowedPaths/);
    assert.match(scopeCommit.stderr, /outside\.js/);

    // 4. Valid contract + allowed staged file -> commit MUST succeed
    execFileSync('git', ['reset', 'HEAD', '--', 'outside.js'], { cwd: repo });
    fs.writeFileSync(path.join(repo, 'ok.js'), 'export const ok = true;\n');
    execFileSync('git', ['add', 'ok.js'], { cwd: repo });
    const okCommit = spawnSync('git', ['commit', '-m', 'should pass'], { cwd: repo, encoding: 'utf8' });
    assert.equal(okCommit.status, 0, okCommit.stderr);

    // 5. Deleting a forbidden file or renaming forbidden -> allowed MUST fail
    fs.writeFileSync(path.join(repo, 'core.js'), 'export const core = 1;\n');
    execFileSync('git', ['add', 'core.js'], { cwd: repo });
    execFileSync('git', ['commit', '--no-verify', '-m', 'seed core'], { cwd: repo });
    fs.writeFileSync(
      path.join(repo, 'approved-task.json'),
      JSON.stringify({
        id: 't4',
        requirements: '提交空表单返回 400。',
        allowedPaths: ['ok.js', 'moved.js'],
        forbiddenPaths: ['core.js'],
        forbiddenScope: ['不删 core.js'],
      })
    );
    execFileSync('git', ['add', 'approved-task.json'], { cwd: repo });
    execFileSync('git', ['rm', 'core.js'], { cwd: repo });
    const delCommit = spawnSync('git', ['commit', '-m', 'should block delete'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(delCommit.status, 0);
    assert.match(delCommit.stderr, /staged_forbidden_path/);

    execFileSync('git', ['checkout', 'HEAD', '--', 'core.js'], { cwd: repo });
    execFileSync('git', ['mv', 'core.js', 'moved.js'], { cwd: repo });
    const mvCommit = spawnSync('git', ['commit', '-m', 'should block rename out of forbidden'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(mvCommit.status, 0);
    assert.match(mvCommit.stderr, /staged_forbidden_path/);

    // 6. Unstaged evidence file must fail under --check-staged
    execFileSync('git', ['reset', 'HEAD', '--', 'moved.js'], { cwd: repo });
    execFileSync('git', ['checkout', 'HEAD', '--', 'core.js'], { cwd: repo });
    fs.unlinkSync(path.join(repo, 'moved.js'));
    fs.writeFileSync(path.join(repo, 'unstaged-ev.js'), 'export const e = 1;\n');
    fs.writeFileSync(
      path.join(repo, 'approved-task.json'),
      JSON.stringify({
        id: 't5',
        requirements: '提交空表单返回 400。',
        allowedPaths: ['ok.js', 'unstaged-ev.js'],
        forbiddenScope: ['不删 core.js'],
        requiredInputs: [{ name: 'ev', producer: 'cli', kind: 'writable', evidence: 'unstaged-ev.js:1', hardGate: true }],
      })
    );
    execFileSync('git', ['add', 'approved-task.json'], { cwd: repo });
    const evCommit = spawnSync('git', ['commit', '-m', 'should block unstaged evidence'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(evCommit.status, 0);
    assert.match(evCommit.stderr, /evidence_file_missing/);

    // 7. Chinese directory path must NOT bypass pre-commit hook
    execFileSync('git', ['reset', 'HEAD', '--', 'approved-task.json'], { cwd: repo });
    const zhDir = path.join(repo, '工作流测试');
    fs.mkdirSync(zhDir, { recursive: true });
    fs.writeFileSync(path.join(zhDir, 'approved-task.json'), JSON.stringify({ id: 't6', requirements: '优化一下', allowedPaths: ['ok.js'] }));
    execFileSync('git', ['add', '工作流测试/approved-task.json'], { cwd: repo });
    const zhCommit = spawnSync('git', ['commit', '-m', 'should block chinese path'], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(zhCommit.status, 0);
    assert.match(zhCommit.stderr, /vague_requirement/);
  });
});

test('install.mjs is idempotent for global links/pointers and skips non-git dirs', () => {
  const installer = path.join(__dirname, 'install.mjs');
  withTempDir((dir) => {
    const fakeHome = path.join(dir, 'home');
    const nonGit = path.join(dir, 'scratch');
    const gitRepo = path.join(dir, 'repo');
    fs.mkdirSync(path.join(fakeHome, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.gemini'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.config', 'opencode'), { recursive: true });
    fs.mkdirSync(nonGit, { recursive: true });
    fs.mkdirSync(path.join(gitRepo, '.git', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(gitRepo, '.git', 'hooks', 'pre-commit'), '#!/usr/bin/env bash\necho existing\n', { mode: 0o755 });

    const r1 = spawnSync(
      process.execPath,
      [installer, '--global', '--home', fakeHome, '--git-hook', nonGit],
      { encoding: 'utf8' }
    );
    assert.equal(r1.status, 0, r1.stderr);
    assert.match(r1.stdout, /skipped_no_git/);
    assert.match(r1.stdout, /skipped_missing_harness:.*\.claude/);
    assert.equal(fs.existsSync(path.join(fakeHome, '.claude')), false);
    assert.equal(fs.lstatSync(path.join(fakeHome, '.codex', 'skills', 'req-gate')).isSymbolicLink(), true);
    assert.equal(fs.lstatSync(path.join(fakeHome, '.agents', 'skills', 'req-gate')).isSymbolicLink(), true);
    assert.equal(fs.lstatSync(path.join(fakeHome, '.gemini', 'config', 'skills', 'req-gate')).isSymbolicLink(), true);
    for (const base of ['.codex', '.agents', '.gemini/config']) {
      const skill = path.join(fakeHome, base, 'skills', 'verify-delivery');
      assert.equal(fs.realpathSync(skill), path.resolve(__dirname, '../verify-delivery'));
      assert.ok(fs.existsSync(path.join(skill, 'verify.mjs')));
    }
    assert.equal(fs.existsSync(path.join(fakeHome, '.config', 'req-gate', 'roles.json')), true);
    assert.equal(fs.readFileSync(path.join(fakeHome, '.config', 'opencode', 'AGENTS.md'), 'utf8').match(/<!-- req-gate -->/g)?.length, 1);

    const r2 = spawnSync(
      process.execPath,
      [installer, '--global', '--home', fakeHome, '--git-hook', gitRepo],
      { encoding: 'utf8' }
    );
    assert.equal(r2.status, 0, r2.stderr);
    assert.match(r2.stdout, /unchanged:/);
    assert.doesNotMatch(r2.stdout, /^(updated|appended|linked):/m);
    assert.match(fs.readFileSync(path.join(fakeHome, '.config', 'opencode', 'AGENTS.md'), 'utf8'), /verify-delivery\/SKILL.md/);
    assert.match(r2.stdout, /inserted_before_exit:|appended_hook:/);
    const hookContent = fs.readFileSync(path.join(gitRepo, '.git', 'hooks', 'pre-commit'), 'utf8');
    assert.match(hookContent, /echo existing/);
    assert.match(hookContent, /req-gate pre-commit/);

    // Re-running hook install is idempotent
    const r3 = spawnSync(
      process.execPath,
      [installer, '--git-hook', gitRepo],
      { encoding: 'utf8' }
    );
    assert.equal(r3.status, 0, r3.stderr);
    assert.match(r3.stdout, /unchanged_hook:/);
    assert.equal(fs.readFileSync(path.join(fakeHome, '.codex', 'AGENTS.md'), 'utf8').match(/<!-- req-gate -->/g)?.length, 1);

    // Trailing `exit 0` hook must insert req-gate BEFORE exit 0 (never dead code)
    const exitRepo = path.join(dir, 'exit-repo');
    fs.mkdirSync(path.join(exitRepo, '.git', 'hooks'), { recursive: true });
    fs.writeFileSync(
      path.join(exitRepo, '.git', 'hooks', 'pre-commit'),
      '#!/bin/sh\necho first\nexit 0\n',
      { mode: 0o755 }
    );
    const r4 = spawnSync(process.execPath, [installer, '--git-hook', exitRepo], { encoding: 'utf8' });
    assert.equal(r4.status, 0, r4.stderr);
    assert.match(r4.stdout, /inserted_before_exit:/);
    const exitHook = fs.readFileSync(path.join(exitRepo, '.git', 'hooks', 'pre-commit'), 'utf8');
    assert.ok(exitHook.indexOf('req-gate pre-commit') < exitHook.lastIndexOf('exit 0'));
    const r5 = spawnSync(process.execPath, [installer, '--git-hook', exitRepo], { encoding: 'utf8' });
    assert.equal(r5.status, 0, r5.stderr);
    assert.match(r5.stdout, /unchanged_hook:/);
  });
});

test('CLI smoke: node --check passes', () => {
  execFileSync(process.execPath, ['--check', CHECKER]);
});

test('approval requires an independent APPROVE, not merely a valid receipt', () => {
  const provenance = ['--author','codex','--reviewer','other','--source','review-1'];
  const rejected = runCheck(['approval','-', ...provenance], 'REJECT\n- missing input\n');
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.match(rejected.stderr, /review_rejected/);
  assert.equal(runCheck(['approval','-','--format-only'], 'APPROVE').status, 2);
  assert.equal(runCheck(['approval','-'], 'APPROVE').status, 1);
  assert.equal(runCheck(['approval','-', ...provenance], 'APPROVE').status, 0);
});

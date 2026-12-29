#!/usr/bin/env node
// Idempotent, zero-dependency installer for req-gate.
// Usage:
//   node install.mjs --global [--home <dir>]
//   node install.mjs --git-hook <repo-dir>
//   node install.mjs --global --git-hook <repo-dir>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHECKER_PATH = path.join(__dirname, 'check-contract.mjs');
const POINTER_MARKER = '<!-- req-gate -->';
const HOOK_START = '# >>> req-gate pre-commit >>>';
const HOOK_END = '# <<< req-gate pre-commit <<<';

function parseArgs(argv) {
  const opts = {
    global: false,
    home: os.homedir(),
    gitHookRepo: null,
    skillSource: __dirname,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--global') {
      opts.global = true;
    } else if (arg === '--home') {
      opts.home = path.resolve(argv[i + 1] || '');
      i += 1;
    } else if (arg === '--git-hook') {
      opts.gitHookRepo = path.resolve(argv[i + 1] || '');
      i += 1;
    } else if (arg === '--skill-source') {
      opts.skillSource = path.resolve(argv[i + 1] || '');
      i += 1;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  if (!opts.global && !opts.gitHookRepo) {
    throw new Error('用法: node install.mjs [--global [--home <dir>]] [--git-hook <repo-dir>]');
  }
  return opts;
}

function ensureSymlink(sourceDir, linkPath) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try {
    const stat = fs.lstatSync(linkPath);
    if (stat.isSymbolicLink() && fs.readlinkSync(linkPath) === sourceDir) {
      return `unchanged:${linkPath}`;
    }
    throw new Error(`目标已存在且不是指向 ${sourceDir} 的软链: ${linkPath}`);
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
  fs.symlinkSync(sourceDir, linkPath, 'dir');
  return `linked:${linkPath}`;
}

function ensurePointer(mdPath, skillMdRef, hasDelivery) {
  fs.mkdirSync(path.dirname(mdPath), { recursive: true });
  const delivery = hasDelivery
    ? ` 开发新功能、修故障、续做已定任务或交付前，按 \`${skillMdRef.replace('/req-gate/', '/verify-delivery/')}\` 确立验收用例/复现、修复并复验。`
    : '';
  const line = `${POINTER_MARKER}- 需求有多义、碰资金/权限/生产/账本红线、新增依赖外部输入的硬门禁，或用户说「先讨论/别急着写」时，先读 \`${skillMdRef}\`。${delivery}`;
  const existing = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
  if (existing.includes(POINTER_MARKER)) {
    const next = existing.replace(new RegExp(`${POINTER_MARKER}[^\\n]*`), () => line);
    if (next === existing) return `unchanged:${mdPath}`;
    fs.writeFileSync(mdPath, next, 'utf8');
    return `updated:${mdPath}`;
  }
  const sep = existing.length === 0 ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  fs.writeFileSync(mdPath, `${existing}${sep}${line}\n`, 'utf8');
  return `appended:${mdPath}`;
}

function ensureRolesConfig(opts) {
  const target = path.join(opts.home, '.config', 'req-gate', 'roles.json');
  const template = path.join(opts.skillSource, 'roles.example.json');
  if (fs.existsSync(target)) return `unchanged:${target}`;
  if (!fs.existsSync(template)) return `skipped_no_template:${template}`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(template, target);
  return `seeded:${target}`;
}

function installGlobal(opts) {
  const actions = [];
  const delivery = path.resolve(opts.skillSource, '../verify-delivery');
  const hasDelivery = fs.existsSync(path.join(delivery, 'SKILL.md'));
  function linkSkills(link) {
    actions.push(ensureSymlink(opts.skillSource, link));
    if (hasDelivery) actions.push(ensureSymlink(delivery, path.join(path.dirname(link), 'verify-delivery')));
  }
  const universalLink = path.join(opts.home, '.agents', 'skills', 'req-gate');
  linkSkills(universalLink);
  actions.push(ensureRolesConfig(opts));

  const harnesses = [
    {
      root: path.join(opts.home, '.claude'),
      link: path.join(opts.home, '.claude', 'skills', 'req-gate'),
      ruleFile: path.join(opts.home, '.claude', 'CLAUDE.md'),
      skillRef: '~/.claude/skills/req-gate/SKILL.md',
    },
    {
      root: path.join(opts.home, '.codex'),
      link: path.join(opts.home, '.codex', 'skills', 'req-gate'),
      ruleFile: path.join(opts.home, '.codex', 'AGENTS.md'),
      skillRef: '~/.codex/skills/req-gate/SKILL.md',
    },
    {
      root: path.join(opts.home, '.gemini'),
      link: path.join(opts.home, '.gemini', 'config', 'skills', 'req-gate'),
      ruleFile: null,
      skillRef: null,
    },
    {
      root: path.join(opts.home, '.config', 'opencode'),
      link: null,
      ruleFile: path.join(opts.home, '.config', 'opencode', 'AGENTS.md'),
      skillRef: '~/.agents/skills/req-gate/SKILL.md',
    },
  ];
  for (const h of harnesses) {
    if (!fs.existsSync(h.root)) {
      actions.push(`skipped_missing_harness:${h.root}`);
      continue;
    }
    if (h.link) linkSkills(h.link);
    if (h.ruleFile) actions.push(ensurePointer(h.ruleFile, h.skillRef, hasDelivery));
  }
  return actions;
}

function buildHookBlock(checkerPath) {
  const quoted = JSON.stringify(checkerPath);
  return [
    HOOK_START,
    `req_gate_root=$(git rev-parse --show-toplevel)`,
    `req_gate_staged=$(git -c core.quotepath=false diff --cached --name-only --diff-filter=ACMR | grep -E '(^|/)approved-task\\.json$' || true)`,
    `if [ -n "$req_gate_staged" ]; then`,
    `  printf '%s\\n' "$req_gate_staged" | while IFS= read -r req_gate_file; do`,
    `    [ -n "$req_gate_file" ] || continue`,
    `    git show ":$req_gate_file" | node ${quoted} task - --root "$req_gate_root" --check-staged || exit 1`,
    `  done || exit 1`,
    `fi`,
    HOOK_END,
  ].join('\n');
}

function installGitHook(repoDir, checkerPath) {
  const gitDir = path.join(repoDir, '.git');
  if (!fs.existsSync(gitDir)) {
    return [`skipped_no_git:${repoDir}`];
  }
  const resolvedGitDir = fs.statSync(gitDir).isDirectory()
    ? gitDir
    : path.resolve(
        repoDir,
        fs.readFileSync(gitDir, 'utf8').trim().replace(/^gitdir:\s*/, '')
      );
  const hooksDir = path.join(resolvedGitDir, 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  const hookPath = path.join(hooksDir, 'pre-commit');
  const block = buildHookBlock(checkerPath);

  if (!fs.existsSync(hookPath)) {
    fs.writeFileSync(hookPath, `#!/usr/bin/env bash\nset -euo pipefail\n\n${block}\n`, {
      mode: 0o755,
    });
    return [`installed_hook:${hookPath}`];
  }

  const escapedStart = HOOK_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = HOOK_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existing = fs.readFileSync(hookPath, 'utf8');
  if (existing.includes(HOOK_START) && existing.includes(HOOK_END)) {
    const pattern = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`);
    const next = existing.replace(pattern, () => block);
    if (next === existing) {
      fs.chmodSync(hookPath, 0o755);
      return [`unchanged_hook:${hookPath}`];
    }
    fs.writeFileSync(hookPath, next, { mode: 0o755 });
    return [`updated_hook:${hookPath}`];
  }

  const sep = existing.endsWith('\n') ? '\n' : '\n\n';
  const trailingExit = existing.match(/\n(exit\s+0[ \t]*\n?)$/);
  if (trailingExit && trailingExit.index !== undefined) {
    const before = existing.slice(0, trailingExit.index);
    const exitLine = trailingExit[1].endsWith('\n') ? trailingExit[1] : `${trailingExit[1]}\n`;
    const beforeSep = before.endsWith('\n') ? '\n' : '\n\n';
    fs.writeFileSync(hookPath, `${before}${beforeSep}${block}\n\n${exitLine}`, { mode: 0o755 });
    return [`inserted_before_exit:${hookPath}`];
  }
  fs.writeFileSync(hookPath, `${existing}${sep}${block}\n`, { mode: 0o755 });
  return [`appended_hook:${hookPath}`];
}

try {
  const opts = parseArgs(process.argv.slice(2));
  const results = [];
  if (opts.global) {
    results.push(...installGlobal(opts));
  }
  if (opts.gitHookRepo) {
    results.push(...installGitHook(opts.gitHookRepo, CHECKER_PATH));
  }
  for (const line of results) console.log(line);
} catch (error) {
  console.error(`ERROR ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

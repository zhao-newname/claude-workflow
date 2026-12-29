#!/usr/bin/env node
// Zero-dependency mechanical gate for req-gate contracts and review receipts.
// Usage:
//   node check-contract.mjs approval <receipt-file-or--> --author <provider> --reviewer <provider> --source <ref>
//   node check-contract.mjs task <approved-task.json|-> [--root <repo>] [--check-staged]
//   node check-contract.mjs receipt <receipt-file-or--> [--max-lines <n>] [--author <provider> --reviewer <provider> --source <ref>] [--format-only]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const VAGUE_PATTERNS = [
  '优化一下',
  '完善一下',
  '体验好',
  '更好用',
  '更流畅',
  '流畅',
  '大概',
  '应该没问题',
  '尽可能',
  '适当优化',
];

const BAD_PRODUCERS = /^(none|unknown|todo|tbd|n\/a|无|未知|待定|暂无)$/i;
const BLOCKED_HARD_GATE_KINDS = new Set([
  'review_only',
  'readonly',
  'external_unverified',
  'deprecated',
]);

function parseArgs(argv) {
  const [cmd, target, ...rest] = argv;
  const opts = {
    root: null,
    maxLines: 6,
    author: null,
    authorProvided: false,
    reviewer: null,
    source: null,
    checkStaged: false,
    formatOnly: false,
  };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--root') {
      opts.root = rest[i + 1] ? path.resolve(rest[i + 1]) : null;
      i += 1;
    } else if (arg === '--max-lines') {
      const n = Number(rest[i + 1]);
      if (!Number.isInteger(n) || n < 1) {
        throw new Error('--max-lines 必须是正整数');
      }
      opts.maxLines = n;
      i += 1;
    } else if (arg === '--author') {
      opts.authorProvided = true;
      const val = (rest[i + 1] ?? '').trim();
      if (!val || val.startsWith('--')) {
        throw new Error('--author 必须提供非空 provider 名称');
      }
      opts.author = val;
      i += 1;
    } else if (arg === '--reviewer') {
      const val = (rest[i + 1] ?? '').trim();
      if (!val || val.startsWith('--')) {
        throw new Error('--reviewer 必须提供非空 provider 名称');
      }
      opts.reviewer = val;
      i += 1;
    } else if (arg === '--source') {
      const val = (rest[i + 1] ?? '').trim();
      if (!val || val.startsWith('--')) {
        throw new Error('--source 必须提供非空来源引用');
      }
      opts.source = val;
      i += 1;
    } else if (arg === '--check-staged') {
      opts.checkStaged = true;
    } else if (arg === '--format-only') {
      opts.formatOnly = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return { cmd, target, opts };
}

function readInput(target) {
  if (!target) throw new Error('缺少文件路径参数');
  if (target === '-') return fs.readFileSync(0, 'utf8');
  return fs.readFileSync(path.resolve(target), 'utf8');
}

function parseEvidencePath(evidence) {
  const trimmed = String(evidence || '').trim();
  const match = trimmed.match(/^([^:\s][^:]*?)(?::(\d+))?$/);
  if (!match) return null;
  const filePart = match[1];
  // Only treat as a repo path when it looks like a file path (contains / or extension)
  if (!filePart.includes('/') && !/\.[a-z0-9]{1,8}$/i.test(filePart)) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) return null;
  return {
    file: filePart,
    line: match[2] ? Number(match[2]) : null,
  };
}

function patternToRegex(pattern) {
  const normalized = String(pattern).replace(/\\/g, '/');
  const escaped = normalized
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${escaped}$`);
}

function matchesAnyPattern(file, patterns) {
  const normalized = String(file).replace(/\\/g, '/');
  return patterns.some((p) => patternToRegex(p).test(normalized));
}

function getStagedFiles(rootDir) {
  const out = execFileSync(
    'git',
    ['-c', 'core.quotepath=false', 'diff', '--cached', '--name-status', '-z', '--diff-filter=ACMRD'],
    {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    }
  );
  const tokens = out.split('\0').filter((s) => s.length > 0);
  const files = new Set();
  for (let i = 0; i < tokens.length; i += 1) {
    const status = tokens[i];
    if (status.startsWith('R') || status.startsWith('C')) {
      if (tokens[i + 1]) files.add(tokens[i + 1]);
      if (tokens[i + 2]) files.add(tokens[i + 2]);
      i += 2;
    } else if (tokens[i + 1]) {
      files.add(tokens[i + 1]);
      i += 1;
    }
  }
  return [...files];
}

function readEvidenceContent(rootDir, relFile, checkStaged) {
  const normalizedRel = String(relFile).replace(/\\/g, '/').replace(/^\.\//, '');
  if (checkStaged) {
    try {
      return execFileSync('git', ['show', `:${normalizedRel}`], {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 10_000,
      });
    } catch {
      return null;
    }
  }
  const fullPath = path.resolve(rootDir, normalizedRel);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath, 'utf8');
}

function checkTask(task, rootDir, checkStaged = false) {
  const errors = [];
  const warnings = [];
  const addErr = (code, msg, fix) => errors.push({ code, msg, fix });
  const addWarn = (code, msg, fix) => warnings.push({ code, msg, fix });

  if (!task || typeof task !== 'object' || Array.isArray(task)) {
    addErr('invalid_json', '契约必须是 JSON 对象', '参考 templates.md 的 approved-task.json 结构');
    return { errors, warnings };
  }

  for (const field of ['id', 'requirements']) {
    if (typeof task[field] !== 'string' || !task[field].trim()) {
      addErr(`missing_${field}`, `缺少必填字段 ${field}`, `填写非空字符串 ${field}`);
    }
  }

  if (!Array.isArray(task.allowedPaths) || task.allowedPaths.length === 0) {
    addErr(
      'missing_allowedPaths',
      'allowedPaths 必须是非空数组',
      '显式列出本次允许修改的文件或 glob，防止越界改动'
    );
  }

  if (!Array.isArray(task.forbiddenScope) || task.forbiddenScope.length === 0) {
    addWarn(
      'empty_forbiddenScope',
      'forbiddenScope 为空',
      '至少写一条「不做什么」，防止实现期扩写'
    );
  }

  // Vague non-verifiable prose in requirements / acceptance
  const textFields = ['requirements', 'acceptance'];
  for (const field of textFields) {
    const val = task[field];
    if (typeof val !== 'string') continue;
    for (const phrase of VAGUE_PATTERNS) {
      if (val.includes(phrase)) {
        addErr(
          'vague_requirement',
          `${field} 包含不可验收的模糊词「${phrase}」`,
          '改写为「谁在什么条件下做什么 → 可观察/可命令验证的结果；失败时怎样」'
        );
      }
    }
  }

  // Producer reachability checks for requiredInputs
  if (task.requiredInputs !== undefined) {
    if (!Array.isArray(task.requiredInputs)) {
      addErr('invalid_requiredInputs', 'requiredInputs 必须是数组', '参考 templates.md 改为对象数组');
    } else {
      for (const [idx, item] of task.requiredInputs.entries()) {
        const label = item?.name || `requiredInputs[${idx}]`;
        const isHard = item?.hardGate !== false;
        const producer = typeof item?.producer === 'string' ? item.producer.trim() : '';
        const kind = typeof item?.kind === 'string' ? item.kind.trim() : '';
        const evidence = typeof item?.evidence === 'string' ? item.evidence.trim() : '';

        if (isHard) {
          if (BLOCKED_HARD_GATE_KINDS.has(kind)) {
            addErr(
              'unreachable_hard_gate',
              `硬门禁输入「${label}」的 kind=${kind}，不能作为 hardGate 唯一必需输入`,
              '把合法写入口补进本次 allowedPaths，或降级为 optional，或退回阶段 1 重议门禁'
            );
          }
          if (!producer || BAD_PRODUCERS.test(producer)) {
            addErr(
              'missing_producer',
              `硬门禁输入「${label}」缺少合法生产者（producer=${producer || '空'}）`,
              '指明真实写入口（脚本/API/人工表单），或将该输入标为 hardGate: false 并退回阶段 1'
            );
          }
          if (!evidence) {
            addErr(
              'missing_evidence',
              `硬门禁输入「${label}」缺少 evidence`,
              '填入真实的 path:line 或命令输出引用，禁止只写口头承诺'
            );
          } else if (rootDir) {
            const parsed = parseEvidencePath(evidence);
            if (parsed) {
              const content = readEvidenceContent(rootDir, parsed.file, checkStaged);
              if (content === null) {
                addErr(
                  'evidence_file_missing',
                  checkStaged
                    ? `「${label}」的证据文件未暂存或不存在于索引: ${parsed.file}`
                    : `「${label}」的证据文件不存在: ${parsed.file}`,
                  checkStaged
                    ? '先将证据文件纳入提交（git add），或修正 evidence 路径'
                    : `确认 --root=${rootDir} 是否正确，或修正 evidence 路径`
                );
              } else if (parsed.line !== null) {
                const lines = content.split('\n').length;
                if (parsed.line < 1 || parsed.line > lines) {
                  addErr(
                    'evidence_line_out_of_range',
                    `「${label}」的证据行号越界: ${evidence}（文件共 ${lines} 行）`,
                    '更新为当前文件的真实行号'
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // Three-state exit invariants
  const exitState = String(task.exitState || task.status || '').trim().toUpperCase();
  const replanCount = task.replanCount === undefined ? 0 : Number(task.replanCount);

  if (exitState === 'BLOCKED_ON_HUMAN') {
    if (typeof task.ownerAction !== 'string' || !task.ownerAction.trim()) {
      addErr(
        'missing_ownerAction',
        '状态为 BLOCKED_ON_HUMAN，但未具名 ownerAction',
        '写清「谁需要做什么具体动作」，否则只是假等待'
      );
    }
    if (typeof task.verifyCheck !== 'string' || !task.verifyCheck.trim()) {
      addErr(
        'missing_verifyCheck',
        '状态为 BLOCKED_ON_HUMAN，但缺少 verifyCheck',
        '写清哪条命令/检查能证明该人类动作已完成'
      );
    }
  }

  if (exitState === 'UNREACHABLE') {
    if (typeof task.breakpoint !== 'string' || !task.breakpoint.trim()) {
      addErr(
        'missing_breakpoint',
        '状态为 UNREACHABLE，但缺少 breakpoint 证据',
        '写清断在「门禁读取 ← 存储 ← 写入口 ← 真实来源」的哪一环'
      );
    }
    if (!Number.isNaN(replanCount) && replanCount >= 2) {
      addErr(
        'replan_limit_exceeded',
        `同一任务已连续 UNREACHABLE（replanCount=${replanCount}），禁止继续自动退回阶段 1`,
        '立即改为 exitState="BLOCKED_ON_HUMAN"，并填写 ownerAction + verifyCheck 交用户拍板'
      );
    }
  }

  // Check staged files against allowedPaths / forbiddenPaths when requested
  if (checkStaged && rootDir && Array.isArray(task.allowedPaths) && task.allowedPaths.length > 0) {
    const staged = getStagedFiles(rootDir);
    const forbidden = Array.isArray(task.forbiddenPaths) ? task.forbiddenPaths : [];
    for (const file of staged) {
      if (/(^|\/)approved-task\.json$/.test(file)) continue;
      if (forbidden.length > 0 && matchesAnyPattern(file, forbidden)) {
        addErr(
          'staged_forbidden_path',
          `暂存文件命中 forbiddenPaths: ${file}`,
          '移出暂存区（git reset HEAD -- <file>），或先修订并重审契约'
        );
      } else if (!matchesAnyPattern(file, task.allowedPaths)) {
        addErr(
          'staged_outside_allowedPaths',
          `暂存文件超出 allowedPaths: ${file}`,
          '移出暂存区，或确认确实必要后扩充 allowedPaths 并重新过审'
        );
      }
    }
  }

  return { errors, warnings };
}

function checkReceipt(rawText, opts) {
  const {
    maxLines = 6,
    author = null,
    reviewer = null,
    source = null,
    formatOnly = false,
  } = opts || {};
  const errors = [];
  const warnings = [];
  const addErr = (code, msg, fix) => errors.push({ code, msg, fix });

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    addErr('empty_receipt', '审查回执为空', '首行必须为 APPROVE 或 REJECT');
    return { errors, warnings };
  }

  if (!/^(APPROVE|REJECT)$/.test(lines[0])) {
    addErr(
      'invalid_header',
      `回执首行无效:「${lines[0]}」`,
      '首行只能是精确的 APPROVE 或 REJECT；重发一次，两次无效升级给用户'
    );
  }

  if (lines.length > maxLines) {
    addErr(
      'receipt_too_long',
      `回执超过行数上限（${lines.length} > ${maxLines}）`,
      `按 02-codex-prompt 压缩至 ≤${maxLines} 行，删去背景复述与替代设计`
    );
  }

  if (lines[0] === 'APPROVE' && !formatOnly) {
    const normAuthor = author ? author.toLowerCase() : '';
    const normReviewer = reviewer ? reviewer.toLowerCase() : '';
    if (!normAuthor) {
      addErr(
        'missing_author',
        'APPROVE 必须提供 --author 以防自审（纯格式检查请显式加 --format-only）',
        '传入实现方 provider（如 --author antigravity），以及 --reviewer 与 --source'
      );
    }
    if (!normReviewer) {
      addErr(
        'missing_reviewer',
        'APPROVE 必须提供 --reviewer 以防自审（纯格式检查请显式加 --format-only）',
        '传入实际执行审查的独立 provider 名称（如 codex / dsh-acp）'
      );
    } else if (normAuthor && normReviewer === normAuthor) {
      addErr(
        'self_review_forbidden',
        `禁止同源 APPROVE（author=${author}, reviewer=${reviewer}）`,
        '改由不同 provider 的只读审查模型出具回执'
      );
    }
    if (!source) {
      addErr(
        'missing_review_source',
        'APPROVE 必须提供 --source（纯格式检查请显式加 --format-only）',
        '传入可核对的审查来源（如子线程 link / taskId / commit SHA）'
      );
    }
  }

  if (lines[0] === 'REJECT') {
    const items = lines.slice(1).filter((line) => /^([-*]|\d+[.)、])\s*/.test(line));
    if (items.length === 0) {
      addErr(
        'reject_without_items',
        'REJECT 必须至少列出 1 条具体必须改项',
        '用「- 证据 + 不改会怎样」列出 1-3 条'
      );
    } else if (items.length > 3) {
      addErr(
        'reject_too_many_items',
        `REJECT 条目超过 3 条（当前 ${items.length} 条）`,
        '只保留会导致不可逆损失或目标不可达的前 3 条'
      );
    }
  }

  return { errors, warnings };
}

function printResult(result) {
  if (result.errors.length === 0 && result.warnings.length === 0) {
    console.log('PASS');
    return 0;
  }
  for (const w of result.warnings) {
    console.log(`WARN [${w.code}] ${w.msg}\n  → 修复: ${w.fix}`);
  }
  for (const e of result.errors) {
    console.error(`BLOCK [${e.code}] ${e.msg}\n  → 修复: ${e.fix}`);
  }
  return result.errors.length > 0 ? 1 : 0;
}

try {
  const { cmd, target, opts } = parseArgs(process.argv.slice(2));
  if (cmd === 'task') {
    const raw = readInput(target);
    const task = JSON.parse(raw);
    const rootDir = opts.root || (target !== '-' ? path.dirname(path.resolve(target)) : null);
    process.exit(printResult(checkTask(task, rootDir, opts.checkStaged)));
  } else if (cmd === 'receipt' || cmd === 'approval') {
    if (cmd === 'approval' && opts.formatOnly) throw new Error('approval 不接受 --format-only');
    const raw = readInput(target);
    const result = checkReceipt(raw, opts);
    if (cmd === 'approval' && !result.errors.length && raw.trimStart().startsWith('REJECT')) {
      result.errors.push({ code: 'review_rejected', msg: '审查未通过', fix: '按回执修复并复验，取得针对当前版本的新回执' });
    }
    process.exit(printResult(result));
  } else {
    throw new Error('用法: node check-contract.mjs <task|receipt|approval> <file|-> [--root <dir>] [--check-staged] [--max-lines <n>] [--author <p> --reviewer <p> --source <ref>]');
  }
} catch (error) {
  console.error(`ERROR ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

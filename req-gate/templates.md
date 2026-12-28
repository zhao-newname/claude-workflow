# req-gate 极简模板

## 1. 阶段 1 讨论备忘（≤40 行，默认写在当前对话；跨天/重大任务才存 `DISCOVERY-<id>.md`）

```markdown
# DISCOVERY-<id>
PROBLEM: <用户原话≤2句> ｜ 真问题：<一句，禁“优化/完善”>
EVIDENCE: <file:line / 命令输出 / 真实样本，1-5条>
DECISION: <只写 1 个最小闭环方向，不写实现> ｜ 代价：<一句>
REJECTED: <被否方向 — 一句理由>
ASSUMPTION: <未证实假设，阶段2必须反查>
SCOPE_OUT: <明确不做，≤3条>
LATER: <超范围灵感停放区，不进本轮，≤2行，有才写>
OPEN_QUESTIONS: <仍需人拍板，有才写，≤2条>
```

## 2. 阶段 2 Delta 块（追加到现有 `PLAN.md` 末尾，不重写全文；旧块只读不改）

```markdown
## DELTA <id> <YYYY-MM-DD>
+ <新增约束>
- 作废：<旧条定位或编号> → 由 <新条> 取代
~ 修订：<旧句> ⇒ <新句>
```

## 3. 阶段 2 最小契约增量字段（直接合并进现有 `.supervisor/approved-task.json`）

```json
{
  "id": "task-slug-YYYYMMDD",
  "title": "一句话标题",
  "status": "approved",
  "requirements": "谁在什么条件下做什么 → 可观察结果；失败时怎样；不得改变什么。",
  "plan": "docs/PLAN.md#delta-xxx",
  "planReview": "APPROVE (reviewer, commit-or-memo)",
  "allowedPaths": ["src/example.js", "tests/example.test.js"],
  "forbiddenPaths": [".env", "data/**"],
  "forbiddenScope": ["不改核心状态机/支付/权限"],
  "baselineModified": [],
  "baselineUntracked": [],
  "requiredInputs": [
    {
      "name": "示例字段或验收输入",
      "producer": "合法写入口（脚本/API/人工表单名称）",
      "kind": "writable",
      "evidence": "src/example.js:42",
      "hardGate": true
    }
  ],
  "exitState": "IN_PROGRESS",
  "replanCount": 0,
  "ownerAction": "",
  "verifyCheck": "",
  "breakpoint": "",
  "nextStep": "按契约开工，完成后跑验证命令并提交审查。"
}
```

`kind` 允许值：`writable`（本系统可写）/ `human_verified`（有明确人工录入或核验入口）/ `optional`（非硬门禁）/ `review_only` / `readonly` / `external_unverified` / `deprecated`。
后 4 种如果同时设 `hardGate: true`，`check-contract.mjs` 会直接阻断。

---
name: req-gate
description: "需求挖掘讨论（多模型圆桌）与需求→契约转换（可达性反查、Delta 作废、独立挑刺）的极简协议。当需求存在多种业务解释、触碰资金/权限/生产/账本红线、依赖未验证的外部字段/人工回填、旧规则疑似冲突、或用户要求“先讨论/别急着出方案/梳理需求”时使用。简单明确的小改动（路径可枚举且不碰红线）不要触发。"
---

# req-gate：需求挖掘 → 契约转换（极简路由）

> 这是**地图**，不是百科。只在命中条件时按需读取对应文件。

## 1. 什么时候用（硬判据）

- **跳过，直接实现**：改动路径可逐条列出、结果唯一、不碰红线、不依赖未验证的外部输入。
- **开阶段 1 圆桌**（命中任一即开）：
  1. 同一句需求能导出 ≥2 种不同业务结果，或与现行规则冲突；
  2. 触碰资金 / 核销 / 权限 / 账本 / 生产或不可逆操作；
  3. 新增硬门禁/验收条件依赖外部生产者（API / 供应商 / 人工）且链路未验证；
  4. 用户明确说「先讨论 / 别急着写 / 梳理需求」。

## 2. 执行步骤（只加载当前步骤的文件）

### 派活前 · 先探活（禁写死 Agent 名）
- 协议只指定**角色**（圆桌 2 席 / `executor` / `reviewer`），不假设本机有 `claude`、`codex` 或任一固定 Agent。
- 解析优先级：**① 用户本轮指定 → ② 项目明文 `lock` 红线（缺失即停，不静默替换）→ ③ 本机 `~/.config/req-gate/roles.json`（可选偏好，跳过 `exclude`）+ 实时探活**（T3 Code 调 `orchestrator_capabilities`，只选 `canRunChildTask: true`；其他环境查宿主能力或本机 CLI）。
- 偏好 Agent 缺失或禁用时：选**其他可用且异源（`reviewer !== executor`）**的 Agent 接替并如实注明实际调用方；无可用异源 Agent 时标 `BLOCKED_ON_HUMAN` 停下问人。

### 阶段 1 · 挖掘与讨论（发散 + 对抗 + 防发散刹车）
1. 先钉死 1 句 **Anchor（用户原始目标）**。每条新想法/议题必须过筛：**「不处理它，原始目标会失败吗？」** 不会就只记 1 行 `LATER`，禁止展开。
2. 读取 [prompts.md](prompts.md) 的 **「R1 独立盲答」**，并发派给 2 个**当前可用且尽量异源**的独立视角（互不看稿；有分歧再跑 1 轮 **「R2 交叉挑刺」**，硬封顶 2 轮）。
3. 禁止在本阶段输出 CLI / 目录 / 代码方案；**小功能只准找真阻断和做减法，禁止借“顺便/扩展/未来”加新需求**。
4. 事实看证据（`file:line` / 真实样本 / 一手外链），偏好看用户，禁止投票；两方同引一证不算共识，降格为 `ASSUMPTION`。
5. 按 [templates.md](templates.md) 的 **「讨论备忘」** 输出 ≤40 行（默认直接写在当前对话；跨天/重大任务才落盘 `DISCOVERY-<id>.md`）。`DECISION` 只定 **1 个最小闭环**，`LATER` ≤2 行。

### 阶段 2 · 需求转换（收敛 + 可达性 + 挑刺）
1. 直接把备忘压进项目现有契约文件（如 `.supervisor/approved-task.json`），字段参考 [templates.md](templates.md)；**不另建第三套文档**。
2. 对**本次新增或变更的每个硬门禁/必选条件**，倒查：`门禁读取 ← 存储 ← 合法写入口 ← 真实来源`（追到真实来源即停，不画全系统血缘表）。落入 `review_only` / 只读视图 / 不可控外部源的字段，禁止作 hard gate 唯一输入。
3. 若修改或推翻旧规则，在 `PLAN.md`（或现行文档）末尾**只追加**一个 `DELTA` 块，不重写全文。
4. 运行机械门禁（零依赖 Node）：
   ```bash
   node <skill-dir>/check-contract.mjs task <approved-task.json> --root <repo>
   ```
5. 用 [prompts.md](prompts.md) 的 **「阶段 2 转换挑刺」** 让独立模型审 1 轮（≤6 行，首行 `APPROVE` / `REJECT`），并用命令校验回执（**必带 `--author/--reviewer/--source` 防自审**）：
   ```bash
   node <skill-dir>/check-contract.mjs receipt <receipt-file> --author <author-provider> --reviewer <reviewer-provider> --source <thread-link>
   ```
6. 机械门 + `APPROVE` + 用户确认后，才允许进入阶段 3（新上下文只读契约卡 + 派生 `context`，**不带圆桌流水**）。

## 3. 阶段 4 出口三态（回环规则）

- `DONE`：业务结果成立即停。
- `BLOCKED_ON_HUMAN`：必须填写具名 `ownerAction` + `verifyCheck`；**禁止刷无变化心跳**。
- `UNREACHABLE`：附断点证据退回阶段 1，只重开该分歧；**同一任务退回封顶 2 次**，第 3 次强制转 `BLOCKED_ON_HUMAN` 交用户拍板。

## 4. 三条自我约束

- 删掉某个选择，用户最终结果不变 → 只是技术细节，不开圆桌。
- 没有可执行检查的规则不是规则，是愿望。
- 讨论期鼓励反驳与挖盲区；转换挑刺与门禁期禁止扩写与给替代设计。

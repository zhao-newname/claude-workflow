# AI 自动部署说明书（新环境一键接入）

> 本文件面向 AI Agent。用户在新电脑、容器或新工作区把本文件交给你时，按下列步骤直接完成 `req-gate` 与 `verify-delivery` 的安装、自测、模型角色核对和幂等复验。

## 0. 范围与红线

- **只装核心套件**：`req-gate/`（需求圆桌 + 契约门禁）与 `verify-delivery/`（复现/修复/防篡改复验）。两者均为零依赖 Node ESM 脚本。
- **禁止**执行旧版 CLI 安装流程（不要跑 `npm install`、`npm run build`、`npm link`、`cw init`），除非用户明确要求旧版 `cw`。
- **禁止**修改本仓库 `src/` 代码，也不要把本机偏好写回 `req-gate/roles.example.json`。
- **禁止**静默覆盖已有 `~/.config/req-gate/roles.json` 或删除冲突目录；遇冲突先停下报告用户。
- **禁止**在仓库内写入个人绝对路径、凭据或账号信息。

---

## 1. 环境检查与拉取代码

1. 检查工具版本：
   ```bash
   git --version
   node -v
   ```
   - 需要 Node.js `>= 20`（推荐 22/24，CI 使用 Node 24）。版本不足时先停下提示用户升级 Node。
2. 确认仓库位置：
   - 如果当前已在 `claude-workflow` 仓库内，先确认无未提交改动后更新：
     ```bash
     git status -sb
     git pull --ff-only
     ```
   - 如果尚未克隆，默认克隆到用户指定目录或 `~/claude-workflow`（优先 HTTPS，无须提前配 SSH；用户要求 SSH 时改用 `git@github.com:zhao-newname/claude-workflow.git`）：
     ```bash
     git clone https://github.com/zhao-newname/claude-workflow.git ~/claude-workflow
     cd ~/claude-workflow
     ```

---

## 2. 运行自测（先验健康再安装）

```bash
node --test req-gate/check-contract.test.mjs verify-delivery/verify.test.mjs
```

- 必须全部通过（`fail 0`）再继续下一步。若有失败，先定位原因并报告，不要强行安装。

---

## 3. 执行全局安装（幂等）

```bash
node req-gate/install.mjs --global
```

安装器会执行以下操作（无 Git 的临时目录也能生效）：
1. 软链 `req-gate` 和 `verify-delivery` 到 `~/.agents/skills/`，以及本机已存在的 `~/.claude/skills/`、`~/.codex/skills/`、`~/.gemini/config/skills/`。
2. 在本机已存在的 `~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md`、`~/.config/opencode/AGENTS.md` 中幂等写入 1 行 `<!-- req-gate -->` 路由指针（不改动文件原有内容）。
3. 首次创建 `~/.config/req-gate/roles.json`（若已存在则原样保留，不覆盖）。

### 常见异常处理

- **`目标已存在且不是指向 ... 的软链`**：说明旧副本或同名目录占用了目标路径。先查看内容并向用户确认是否替换，**禁止直接 `rm -rf`**。
- **`skipped_missing_harness:<dir>`**：该宿主根目录尚未在当前机器创建（正常跳过）。若用户明确要接入该宿主，先询问或创建其根目录后重跑 `--global`。
- **Windows 上 `EPERM` 无法建目录软链**：提示用户开启 Windows Developer Mode 或使用 WSL 后重试，不要静默跳过。

---

## 4. 按本机实际可用模型核对 `roles.json`

`~/.config/req-gate/roles.json` 决定了圆桌讨论（`roundtable`）、契约/代码审查（`reviewer`）、独立黑盒验收（`verifier`）和执行（`executor`）的默认模型顺序。模板里的模型名可能与当前新环境不同：

1. 探活当前环境实际可用的 Agent / Provider / Model：
   - 在 T3 Code 中调用 `orchestrator_capabilities`，只选 `canRunChildTask: true` 的项；
   - 在其他终端/IDE 中检查本机可用的模型或 CLI（如 `claude`、`codex`、`opencode` 等）。
2. 对比 `~/.config/req-gate/roles.json`：
   - 若模板配置在当前机器均可用，保持不变即可；
   - 若部分 provider/model 在本机不可用，列出本机可用清单，向用户给出替换建议（确保 `reviewer` 与 `verifier` 尽量与主执行者**异源**），经用户确认后仅更新 `~/.config/req-gate/roles.json`。

---

## 5. 可选：为指定 Git 仓库挂载 `pre-commit` 硬门禁

**仅在用户明确指定项目路径时执行**（不要扫描全盘）：

```bash
node req-gate/install.mjs --git-hook <repo-dir>
```

- 该钩子只在本次 `git commit` 暂存了 `approved-task.json` 时触发，用来拦截缺证据/不可达契约和越界改动；普通提交零拦截。

---

## 6. 幂等复验与交付汇报

1. 再跑一次全局安装，验证完全幂等：
   ```bash
   node req-gate/install.mjs --global
   ```
   预期所有已安装项均输出 `unchanged:...`，无 `ERROR`。
2. 按以下 4 项简洁汇报给用户：
   - 仓库路径与当前 commit SHA（`git rev-parse --short HEAD`）
   - 自测结果（通过/失败用例数）
   - 已接入的宿主软链与规则指针（以及跳过的未安装宿主）
   - `~/.config/req-gate/roles.json` 与当前机器可用模型的匹配情况（及是否需要调整）
3. 提醒用户：**新开会话即自动生效**；已打开的老会话如需立刻启用，直接让 AI 读取 `~/.agents/skills/req-gate/SKILL.md` 或 `~/.agents/skills/verify-delivery/SKILL.md`。

---

## 后续升级（已有环境）

```bash
cd <claude-workflow-dir> && git pull --ff-only && node req-gate/install.mjs --global
```

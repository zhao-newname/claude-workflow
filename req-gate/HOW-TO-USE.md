# req-gate 使用说明（跨电脑极简版）

## 新电脑一键接入（单源软链，幂等，可重复执行）

```bash
git clone https://github.com/zhao-newname/claude-workflow.git
cd claude-workflow

# 全局入口（提供 req-gate、verify-delivery 两个 Skill，无 Git 目录也能使用）：
#   1. 软链到 ~/.agents/skills 及本机已存在的 ~/.claude / ~/.codex / ~/.gemini 目录
#   2. 在已存在的 ~/.claude/CLAUDE.md、~/.codex/AGENTS.md、~/.config/opencode/AGENTS.md 追加 1 行路由指针
#   3. 首次创建 ~/.config/req-gate/roles.json（本机角色→模型偏好表，不覆盖已有修改）
node req-gate/install.mjs --global

# 可选：为长期维护的 Git 仓库挂载 pre-commit（只检查 staged 的 approved-task.json；无 .git 会自动跳过）
node req-gate/install.mjs --git-hook <repo-dir>
```

已有机器升级：

```bash
git pull && node req-gate/install.mjs --global
```

（`pre-commit` 只管提交不管起笔；“先讨论再写”仍靠全局 Skill + 1 行指针。）

## 交付前验收

项目有明确目标时，按 [verify-delivery](../verify-delivery/SKILL.md) 选择具名用例。已打开的老会话可显式要求「读 ~/.agents/skills/verify-delivery/SKILL.md，按原步骤复验」。全局指针用于发现，不能保证每个宿主执行。

## 契约和审查（零依赖）

```bash
# 校验契约（模糊词、生产者可达性、证据文件/行号、三态出口、退回上限）
node req-gate/check-contract.mjs task <approved-task.json> --root <repo>

# 放行判断。拒绝、无来源或同 provider 的批准均阻断，来源真实性和版本仍须核对
node req-gate/check-contract.mjs approval <file-or--> --author <provider> --reviewer <provider> --source <thread-link>

# 回执校验。有效的 REJECT 也会返回 0，仅用于接收和解析
node req-gate/check-contract.mjs receipt <file-or--> --author <provider> --reviewer <provider> --source <thread-link>
```

## 自测

```bash
node --test req-gate/check-contract.test.mjs verify-delivery/verify.test.mjs
```

# req-gate 使用说明（跨电脑极简版）

## 新电脑一键接入（单源软链，幂等，可重复执行）

```bash
git clone https://github.com/zhao-newname/claude-workflow.git
cd claude-workflow

# 全局无感入口（无 Git 临时目录也自动生效）：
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

## 两条命令行入口（零依赖）

```bash
# 校验契约（模糊词、生产者可达性、证据文件/行号、三态出口、退回上限）
node req-gate/check-contract.mjs task <approved-task.json> --root <repo>

# 校验审查回执（首行 APPROVE/REJECT、≤6 行、REJECT 1-3 条；APPROVE 默认必带 --author/--reviewer/--source，纯格式校验加 --format-only）
node req-gate/check-contract.mjs receipt <file-or--> --author <provider> --reviewer <provider> --source <thread-link>
```

## 自测

```bash
node --test req-gate/check-contract.test.mjs
```

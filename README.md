# Claude Workflow

## 🤖 新环境一键部署（直接交给 AI）

本仓库当前核心维护两套零依赖 Agent 工作流套件：
- **`req-gate/`**：需求圆桌讨论、防发散刹车、契约可达性反查与跨模型独立审查门禁。
- **`verify-delivery/`**：开发/修 Bug/交付前的正反例与复现锁（含测试防篡改 SHA-256 校验与独立黑盒复验闭环）。

在新电脑或新环境里，直接把下面这句话发给你的 AI（Claude Code / Codex / OpenCode / T3 Code / Antigravity 等），它会自动拉取、自测、全局软链并核对本机模型配置：

> 读取 https://github.com/zhao-newname/claude-workflow/blob/main/AI_SETUP.md 并按步骤在本机完成安装、自测与模型角色核对。

- **AI 执行手册**：[AI_SETUP.md](AI_SETUP.md)
- **人工速查手册**：[req-gate/HOW-TO-USE.md](req-gate/HOW-TO-USE.md)
- **核心技能入口**：[req-gate/SKILL.md](req-gate/SKILL.md) ｜ [verify-delivery/SKILL.md](verify-delivery/SKILL.md)

---

## Legacy: Claude Workflow CLI (`cw`)

**Let Claude Code remember your work across context resets.**

**cw** solves the context reset problem with the **Dev Docs pattern**: a three-file structure (plan, context, tasks) that persists your progress, decisions, and next steps. When context resets, Claude reads these files and resumes instantly—no re-explanation needed.

---

## 🚀 Quick Start

### 1. Installation

**From source:**

```bash
git clone https://github.com/zhao-newname/claude-workflow.git
cd claude-workflow
npm install && npm run build && npm link
```

**From npm** (when published):

```bash
npm install -g claude-workflow
```

### 2. Initialize Your Project

```bash
cd your-project
cw init
```

This creates the `.claude/` structure with hooks, skills, and commands.

### 3. Use in Claude Code

Start a task:

```
/dev-docs implement-user-authentication
```

Claude creates the three-file structure and begins planning. Update progress as you work:

```
/dev-docs-update
```

After context reset, simply say "继续" or "resume" and Claude reads the files to continue seamlessly.

---

## ✨ Core Features

- **Dev Docs Pattern**: Three-file structure (plan, context, tasks) survives context resets
- **Skills Auto-Activation**: 10+ built-in skills automatically suggested based on context
- **Hooks System**: Extensible automation (skill activation, file tracking, etc.)
- **Interactive CLI**: Smart defaults, 5-minute setup, CI/CD ready

---

## 📖 Documentation

- **[🚀 Getting Started](GETTING_STARTED.md)** - Detailed installation and setup
- **[💡 Best Practices](BEST_PRACTICES.md)** - Tips and tricks for efficient workflow
- **[📖 Complete Guide](docs/user/GUIDE.md)** - From basics to advanced usage
- **[⚡ Quick Reference](docs/user/QUICK_REFERENCE.md)** - Command cheatsheet
- **[📚 All Documentation](docs/README.md)** - Full documentation index

---

## 🔄 Coming Soon

- Multi-agent collaboration (Planner + Executor + Reviewer)
- Workflow engine for complex orchestration
- TUI visualization for real-time agent status
- Template system for projects and skills
- More built-in skills (testing, documentation, security, etc.)

---

## 📊 Project Status

**Version:** 0.1.0 (MVP)
**Status:** ✅ Ready for testing

**Working:**
- ✅ Dev Docs mechanism (validated)
- ✅ Skills auto-activation
- ✅ Hooks system
- ✅ Interactive CLI
- ✅ 71 unit tests + 21 E2E tests

**Next:**
- 🔄 Multi-agent support
- 🎨 More skills and templates

---

## 🤝 Contributing

Contributions welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

---

## 📝 License

Apache-2.0

---

## 📞 Support

- **Issues**: [GitHub Issues](https://github.com/your-org/claude-workflow/issues)
- **Discussions**: [GitHub Discussions](https://github.com/your-org/claude-workflow/discussions)
- **Documentation**: [docs/](docs/)

---

## 🙏 Acknowledgments

Inspired by:
- [claude-code-infrastructure-showcase](https://github.com/diet103/claude-code-infrastructure-showcase) - Dev Docs pattern and hooks
- The Claude Code community
- Everyone frustrated with context resets

---

**Built with ❤️ for developers who want their AI to remember.**

# VEXUSN development tooling

This setup improves the coding workflow only. These tools are not customer-facing VEXUSN runtime dependencies.

## What is configured in this branch

- **Context7 MCP**: remote documentation lookup at `https://mcp.context7.com/mcp`.
- **Playwright MCP**: launched through `npx -y @playwright/mcp@latest`.
- **GitHub Copilot instructions**: `.github/copilot-instructions.md` records VEXUSN architecture, cost, security, and verification boundaries.

VS Code reads the project MCP configuration from `.vscode/mcp.json`. Review the servers and approve their startup when prompted. Context7 can be used without an API key at lower/default rate limits; an API key is optional and must never be committed. Playwright's first launch downloads its package through npm/npx, so Node.js 20+ and network access are required. No application dependency or production service is added.

## Install the remaining agent workflows

Install these in the coding-agent environment, not in the VEXUSN production app.

### 1. Superpowers

For GitHub Copilot CLI, follow the repository's current official plugin instructions:

```bash
copilot plugin marketplace add obra/superpowers-marketplace
copilot plugin install superpowers@superpowers-marketplace
```

This is a Copilot CLI plugin workflow; it does not automatically install into every GitHub Copilot surface or VS Code extension. Restart the CLI session and verify that the skills are available before relying on them.

Official source: https://github.com/obra/superpowers

### 2. GitHub Spec Kit

Prerequisites: Python 3.11+ and `uv`.

```bash
uv tool install specify-cli
```

For this existing repository, first ensure the current work is committed or safely isolated on a feature branch. Then initialize Spec Kit in place for GitHub Copilot:

```bash
specify init --here --force --integration copilot
```

**Important:** `--force` permits initialization in a non-empty repository and can replace files at conflicting managed paths. Inspect the generated diff immediately. Do not accept overwrites of existing VEXUSN instructions or project files; reconcile them manually before committing.

For a bounded feature, use the Copilot Spec Kit skills one at a time and review each result:

```text
/speckit-constitution
/speckit-specify
/speckit-clarify
/speckit-plan
/speckit-tasks
/speckit-analyze
/speckit-implement
/speckit-converge
```

Do not retroactively specify the entire existing application. Start with the next independently reviewable feature.

Official source: https://github.com/github/spec-kit

### 3. UI UX Pro Max

Install the CLI in the coding environment:

```bash
npm install -g ui-ux-pro-max-cli
uipro init --ai copilot
```

Review every generated file before committing. Do not use `--force` unless existing generated files have been inspected and safely backed up. Use the skill for design research and implementation guidance, not as permission to redesign unrelated screens.

Official source: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill

## Safe operating sequence

1. Open this branch in the supported coding environment.
2. Review and approve the two MCP server definitions in `.vscode/mcp.json`.
3. Verify Context7 can retrieve documentation for the exact library/version in use.
4. Verify Playwright MCP can open a harmless local or Preview page; do not sign into production.
5. Install Superpowers only in a supported Copilot CLI environment.
6. Install Spec Kit and initialize it on this isolated branch; inspect generated files before accepting them.
7. Install UI UX Pro Max for Copilot and inspect generated files.
8. Run the existing tests and review the complete diff.
9. Keep all resulting changes in a draft PR until reviewed. Do not merge or deploy as part of tooling setup.

## Cost and security notes

- The repository configuration does not add dependencies to `production/package.json` or change the deployed application.
- Context7's hosted service is external; use its default free access unless the owner separately approves a paid plan.
- Playwright MCP runs locally through npm/npx and may download browser tooling when used. Review package prompts and keep it limited to test environments.
- Superpowers, Spec Kit, and UI UX Pro Max are developer workflows. Review their upstream licenses, versions, generated files, and update behavior before team-wide adoption.
- Do not add API keys, personal access tokens, cookies, session exports, or production secrets to this repository.

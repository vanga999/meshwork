# Meshwork

[简体中文](README.zh-CN.md) · [User guide](docs/guide.md) · [Design](docs/design.md) · [MIT](LICENSE)

Meshwork is a local-first desktop workspace. Turn a checkbox in a Markdown note into a task for Codex or Claude Code, run it in a local project, then review the result and write it back to the original note.

![Today with scheduled tasks and a calendar event alongside the inbox and recent notes](docs/screenshots/today-en.png)

## Features

- **Personal planning.** Capture tasks in Inbox, schedule them in Today or Calendar, and track longer-term goals with regular reviews.
- **Local notes.** Keep Markdown files, screenshots, and drawings together. Share a note with one bot or a group to discuss an idea before acting on it.
- **Task review.** Follow each step on the task card, inspect deliverables, and request changes before marking the task complete.
- **Visual workflows.** Combine agents, parallel branches, and human approvals in a workflow you can reuse across projects.

## Quick start

Install Node.js 24.15+ and pnpm, then run these commands from the repository root.

```sh
pnpm install
pnpm dev
```

Notes and planning work without an agent. To run AI tasks, install and sign in to either a Codex CLI with App Server support or Claude Code 2.1.259+. Add a local folder in **Projects** and select **Run task**.

## Turn a note into a task

In the **Field guide** example, find **Verify the map links** under **Action items** and click **New task**. Review the project and instructions before running it. Give the note an icon and star it to keep it in **Favorites**.

![Field guide in the Markdown editor with a starred note and a New task button beside each open item](docs/screenshots/documents-en.png)

## macOS notch panel

Hover at the top center of the built-in display to see your next meeting and pending tasks. Open **Quick note** to jot down an idea or paste a screenshot.

<img src="docs/screenshots/notch-en.png" width="432" alt="Notch panel with a meeting countdown, two tasks and the Quick note shortcut">

*Screenshots use sample notes, tasks and calendar events.*

## Development

Meshwork uses Electron, React, TypeScript, and SQLite. Start with [src/renderer](src/renderer) for the UI, [src/main](src/main) for the Electron main process, and [src/runtime](src/runtime) for task execution and storage.

| Command | Purpose |
| --- | --- |
| `pnpm typecheck` | Check TypeScript types |
| `pnpm test` | Run automated tests |
| `pnpm build` | Check types and build the app |
| `pnpm start` | Launch an existing build |
| `pnpm dev:apple` | Build and launch with Apple Calendar and Reminders support |

Apple integration requires macOS 14+, Xcode Command Line Tools, and Node-API headers. See the [setup guide](docs/guide.md#weekly-planning-and-apple-services-development-preview).

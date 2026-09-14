# GitHub Copilot Instructions for VisionBoard

## Project Overview

VisionBoard is a web-based canvas tool for organizing images and creating hierarchical boards. It supports both a web-based Express backend and a Tauri desktop application.

## Tech Stack

- **Backend**: Express.js with file-based JSON storage
- **Frontend**: Vanilla JavaScript + SVG.js 2.7.1
- **Desktop**: Tauri (Rust) for native app
- **Testing**: Playwright for browser automation
- **File Handling**: Multer for uploads, UUID for unique naming

## Issue Tracking with bd

**CRITICAL**: This project uses **bd (beads)** for ALL task tracking. Do NOT create markdown TODO lists.

### Essential Commands

```bash
# Find work
bd ready --json                    # Unblocked issues

# Create and manage
bd create "Title" -t bug|feature|task -p 0-4 --json
bd update <id> --status in_progress --json
bd close <id> --reason "Done" --json
```

### Workflow

1. **Check ready work**: `bd ready --json`
2. **Claim task**: `bd update <id> --status in_progress`
3. **Work on it**: Implement, test, document
4. **Discover new work?** `bd create "Found bug" -p 1 --deps discovered-from:<parent-id> --json`
5. **Complete**: `bd close <id> --reason "Done" --json`

### Priorities

- `0` - Critical (security, data loss, broken builds)
- `1` - High (major features, important bugs)
- `2` - Medium (default, nice-to-have)
- `3` - Low (polish, optimization)
- `4` - Backlog (future ideas)

## Project Structure

```
visionboard/
├── server/
│   ├── app.js           # Main Express server with canvas CRUD API
│   ├── routes/
│   │   ├── files.js     # Image upload handling
│   │   └── tree.js      # Canvas tree/hierarchy management
│   └── storage/         # File-based persistence
├── public/
│   ├── index.html       # Main application page
│   ├── css/main.css     # Application styles
│   └── js/              # Frontend JavaScript modules
│       ├── canvas.js    # SVG.js canvas management
│       ├── api-adapter.js # Unified API for Express/Tauri
│       └── ...
└── src-tauri/           # Tauri desktop app
    └── src/lib.rs       # Rust backend commands
```

## Coding Guidelines

### Testing
- Tests use Playwright for browser automation
- Run individual tests: `node temp/test-[name].js`
- Tests require the server to be running on port 3001

### SVG.js v2.7.1 Notes
- Use `element.attr('key', value)` for properties
- Use `element.data('key', value)` for custom data
- DOM methods can supplement SVG.js when needed

## Important Rules

- Use bd for ALL task tracking
- Always use `--json` flag for programmatic use
- Do NOT create markdown TODO lists

For detailed workflows, see [AGENTS.md](../AGENTS.md)

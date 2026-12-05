# Suika Desktop

The Electron desktop application for the local Suika vector graphics editor. It runs purely locally and does not require the multiplayer backend.

English | [中文](./README_zh.md)

![Suika Desktop](./screenshot.png)

## Features

- **Multi-Tab Workspace**: Open, switch, and close multiple `.suika` documents in a single tabbed window (`Ctrl+Tab` / `Ctrl+Shift+Tab`, `Cmd/Ctrl+N`, `Cmd/Ctrl+W`), with an unsaved-change indicator and save confirmation when closing tabs or quitting.
- **Home Page & Recent Files**: Start from a dedicated Home view to create a new file, open existing documents, or revisit recently opened/saved files (with Reveal in Finder/Folder and Remove actions).
- **Native File I/O**: Save, Save As, and export SVG/PNG through native OS dialogs, with protection against overwriting a file already open in another tab.
- **OS Integration & Drag-and-Drop**: Open `.suika` files via file association, command-line arguments, single-instance handoff, or by dragging and dropping them onto the window.
- **Sandboxed Renderer**: The editor renderer runs with `contextIsolation` and `sandbox` enabled, accessing native capabilities only through the minimal `window.suikaDesktop` preload bridge.

## Development

Run from the repository root:

```bash
pnpm install
pnpm desktop:dev
```

This builds `@suika/core` and the Electron main/preload bundles, starts the Vite dev server for `@suika/suika`, and launches Electron connected to it.

## Build & Packaging

```bash
pnpm desktop:build
```

- Runs `pnpm desktop:clean`, builds the Web renderer (`apps/suika/build`) and Electron scripts (`dist/`), then packages the app with `electron-builder`.
- Installers are written to `apps/suika-desktop/release/` (`dmg` on macOS, `nsis` on Windows, `AppImage` on Linux).
- Use `pnpm desktop:clean` to remove `dist/` and `release/`.
- Use `pnpm desktop:icons` to regenerate `resources/icon.png` and `resources/icon.icns` from `resources/icon.svg` (requires macOS `iconutil` for `.icns`).

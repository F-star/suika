# Suika Desktop

Suika 矢量图形编辑器的本地 Electron 桌面客户端。纯本地运行，不依赖多人协同后端服务。

简体中文 | [English](./README.md)

![Suika Desktop](./screenshot.png)

## 特性

- **多标签页工作区**：在单个窗口中打开、切换和关闭多个 `.suika` 文档（支持 `Ctrl+Tab` / `Ctrl+Shift+Tab`、`Cmd/Ctrl+N`、`Cmd/Ctrl+W`），提供未保存状态标识以及关闭标签页/退出应用时的保存确认提示。
- **Home 首页与最近文件**：启动时展示独立的 Home 首页，可快速新建文档、打开本地文件，或访问最近打开/保存的文件列表（支持在 Finder/文件夹中显示、从列表移除）。
- **原生文件读写**：通过系统原生对话框完成打开、保存、另存为以及 SVG/PNG 导出，并防止另存为覆盖已在其他标签页中打开的文件。
- **系统集成与拖拽打开**：支持 `.suika` 文件关联、命令行参数打开、单实例接管，以及直接将 `.suika` 文件拖拽到窗口打开。
- **沙箱安全隔离**：编辑器渲染进程启用了 `contextIsolation` 与 `sandbox`，仅通过最小化的 `window.suikaDesktop` preload 接口访问原生能力。

## 开发运行

在仓库根目录执行：

```bash
pnpm install
pnpm desktop:dev
```

该命令会构建 `@suika/core` 和 Electron 主进程/preload 脚本，启动 `@suika/suika` 的 Vite 开发服务器，并拉起 Electron 客户端连接该服务。

## 构建与打包

```bash
pnpm desktop:build
```

- 构建前会自动执行 `pnpm desktop:clean`，随后构建 Web 渲染层（`apps/suika/build`）与 Electron 脚本（`dist/`），最后通过 `electron-builder` 打包。
- 打包产物输出至 `apps/suika-desktop/release/` 目录（macOS 为 `dmg`，Windows 为 `nsis`，Linux 为 `AppImage`）。
- 运行 `pnpm desktop:clean` 可清理 `dist/` 与 `release/` 目录。
- 运行 `pnpm desktop:icons` 可根据 `resources/icon.svg` 重新生成 `resources/icon.png` 和 `resources/icon.icns`（生成 `.icns` 需在 macOS 上使用 `iconutil`）。

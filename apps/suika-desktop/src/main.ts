import { readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  app,
  BaseWindow,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  shell,
} from 'electron';

import { AppWindow, devIconPath } from './app-window';
import {
  type DocumentContent,
  getDocumentSession,
  resolveContentRequest,
} from './document-session';
import {
  addRecentFile,
  isRecentFile,
  listRecentFiles,
  onRecentFilesChange,
  removeRecentFile,
} from './recent-files';

const SUIKA_FILE_FILTERS = [{ name: 'Suika document', extensions: ['suika'] }];

/** New windows start on Home. */
const createWindow = () => new AppWindow();

const getOwnerWindow = (webContents: Electron.WebContents) =>
  AppWindow.fromWebContents(webContents)?.window;

/** Opens the file in a new tab, or focuses the tab where it is already open. */
const openDocumentPath = async (
  appWindow: AppWindow | undefined,
  filePath: string,
) => {
  try {
    filePath = await realpath(filePath);
    // Validate before creating a tab, so an unreadable file cannot end up as
    // an empty document that overwrites it on save.
    JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    const options = {
      type: 'error' as const,
      message: `Could not open "${path.basename(filePath)}".`,
      detail: String(error),
    };
    if (appWindow) dialog.showMessageBox(appWindow.window, options);
    else dialog.showMessageBox(options);
    return;
  }

  addRecentFile(filePath);
  for (const existingWindow of AppWindow.all()) {
    const tab = existingWindow.findTabByPath(filePath);
    if (tab) {
      existingWindow.window.focus();
      existingWindow.activateTab(tab.id);
      return;
    }
  }
  (appWindow ?? new AppWindow()).openEditorTab(filePath);
};

const openDocument = async (appWindow: AppWindow | undefined) => {
  const options: Electron.OpenDialogOptions = {
    properties: ['openFile'],
    filters: SUIKA_FILE_FILTERS,
  };
  const result = appWindow
    ? await dialog.showOpenDialog(appWindow.window, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return;
  await openDocumentPath(appWindow, result.filePaths[0]);
};

const saveActiveTab = (window: BaseWindow | undefined, saveAs: boolean) => {
  const appWindow = AppWindow.fromBaseWindow(window);
  appWindow?.getActiveTab()?.session.save(appWindow.window, saveAs);
};

const openTextFile = async (
  window: BaseWindow,
  filters: Electron.FileFilter[],
) => {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile'],
    filters,
  });
  if (result.canceled || !result.filePaths[0]) return null;

  const filePath = result.filePaths[0];
  try {
    return {
      content: await readFile(filePath, 'utf8'),
      name: path.basename(filePath),
      path: filePath,
    };
  } catch (error) {
    if (!window.isDestroyed()) {
      await dialog.showMessageBox(window, {
        type: 'error',
        message: `Could not open "${path.basename(filePath)}".`,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    return null;
  }
};

const buildMenu = () => {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New File',
          accelerator: 'CommandOrControl+N',
          click: (_item, window) => {
            (
              AppWindow.fromBaseWindow(window) ?? createWindow()
            ).openEditorTab();
          },
        },
        {
          label: 'Open…',
          accelerator: 'CommandOrControl+O',
          click: (_item, window) =>
            openDocument(AppWindow.fromBaseWindow(window)),
        },
        { type: 'separator' },
        {
          id: 'save',
          label: 'Save',
          accelerator: 'CommandOrControl+S',
          click: (_item, window) => saveActiveTab(window, false),
        },
        {
          id: 'save-as',
          label: 'Save As…',
          accelerator: 'CommandOrControl+Shift+S',
          click: (_item, window) => saveActiveTab(window, true),
        },
        { type: 'separator' },
        {
          label: 'Close Tab',
          accelerator: 'CommandOrControl+W',
          click: (_item, window) => {
            const appWindow = AppWindow.fromBaseWindow(window);
            const tab = appWindow?.getActiveTab();
            // On Home there is no tab to close, so close the window instead.
            if (appWindow && tab) appWindow.closeTab(tab.id);
            else window?.close();
          },
        },
        ...(isMac
          ? []
          : [{ type: 'separator' } as const, { role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    ...(process.env.SUIKA_DEV_SERVER_URL
      ? [
          {
            label: 'View',
            submenu: [{ role: 'toggleDevTools' } as const],
          },
        ]
      : []),
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        {
          label: 'Select Next Tab',
          accelerator: 'Control+Tab',
          click: (_item, window) =>
            AppWindow.fromBaseWindow(window)?.activateAdjacentTab(1),
        },
        {
          label: 'Select Previous Tab',
          accelerator: 'Control+Shift+Tab',
          click: (_item, window) =>
            AppWindow.fromBaseWindow(window)?.activateAdjacentTab(-1),
        },
        { type: 'separator' },
        { role: 'close', accelerator: 'CommandOrControl+Shift+W' },
        ...(isMac ? [{ role: 'front' } as const] : []),
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
};

/** Document paths passed on the command line, e.g. by the OS on Windows and Linux. */
const getFilePathsFromArgv = (argv: string[], workingDirectory: string) =>
  argv
    .slice(1)
    .filter(
      (arg) =>
        !arg.startsWith('-') && path.extname(arg).toLowerCase() === '.suika',
    )
    .map((arg) => path.resolve(workingDirectory, arg));

let isAppReady = false;
const pendingFilePaths: string[] = [];

/**
 * Opens files handed over by the OS in the focused window, falling back to
 * any window or a new one. Files are opened one by one so the same file is
 * never opened twice. With no files, just brings a window to the front.
 */
const openFilePaths = async (filePaths: string[]) => {
  if (!isAppReady) {
    pendingFilePaths.push(...filePaths);
    return;
  }
  const appWindow =
    AppWindow.fromBaseWindow(BaseWindow.getFocusedWindow() ?? undefined) ??
    AppWindow.all()[0] ??
    createWindow();
  if (appWindow.window.isMinimized()) appWindow.window.restore();
  appWindow.window.focus();
  for (const filePath of filePaths) {
    await openDocumentPath(appWindow, filePath);
  }
};

// Windows and Linux start a new process for every opened file; hand the file
// over to the running instance instead.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();

app.on('second-instance', (_event, argv, workingDirectory) => {
  openFilePaths(getFilePathsFromArgv(argv, workingDirectory));
});

// macOS: double-clicking a document or dropping it on the Dock icon. May fire
// before the app is ready when the app is launched this way.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  openFilePaths([filePath]);
});

let isQuitConfirmed = false;

app.on('before-quit', (event) => {
  if (isQuitConfirmed) return;
  event.preventDefault();
  (async () => {
    const appWindows = AppWindow.all();
    for (const appWindow of appWindows) {
      if (!(await appWindow.confirmClose())) return;
    }
    for (const appWindow of appWindows) appWindow.skipCloseConfirmation();
    isQuitConfirmed = true;
    app.quit();
  })();
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;

  if (devIconPath) app.dock?.setIcon(devIconPath);
  Menu.setApplicationMenu(buildMenu());

  ipcMain.handle('document:open', (event) =>
    openDocument(AppWindow.fromWebContents(event.sender)),
  );
  ipcMain.handle('document:get-initial', async (event) => {
    const filePath = getDocumentSession(event.sender)?.getFilePath();
    return filePath ? readFile(filePath, 'utf8') : null;
  });
  ipcMain.on(
    'document:content',
    (_event, requestId: number, content: DocumentContent) =>
      resolveContentRequest(requestId, content),
  );
  ipcMain.handle('svg:open', (event) => {
    const window = getOwnerWindow(event.sender);
    if (!window) return null;
    return openTextFile(window, [{ name: 'SVG', extensions: ['svg'] }]);
  });
  ipcMain.handle(
    'document:save',
    (event, content: string, historyId: string, saveAs: boolean) => {
      const session = getDocumentSession(event.sender);
      const window = getOwnerWindow(event.sender);
      if (!session || !window) return null;
      return session.saveContent(window, content, historyId, saveAs);
    },
  );
  ipcMain.on('document:history-changed', (event, historyId: string) => {
    getDocumentSession(event.sender)?.setHistoryId(historyId);
  });
  ipcMain.on('document:loaded', (event, historyId: string) => {
    getDocumentSession(event.sender)?.markLoaded(historyId);
  });
  ipcMain.handle(
    'export:save',
    async (event, data: Uint8Array, suggestedName: string) => {
      const window = getOwnerWindow(event.sender);
      if (!window) return null;
      const result = await dialog.showSaveDialog(window, {
        defaultPath: suggestedName,
      });
      if (result.canceled || !result.filePath) return null;
      try {
        await writeFile(result.filePath, data);
        return result.filePath;
      } catch (error) {
        if (!window.isDestroyed()) {
          await dialog.showMessageBox(window, {
            type: 'error',
            message: `Could not save "${path.basename(result.filePath)}".`,
            detail: error instanceof Error ? error.message : String(error),
          });
        }
        return null;
      }
    },
  );

  ipcMain.handle('shell:get-state', (event) =>
    AppWindow.fromShell(event.sender)?.getShellState(),
  );
  ipcMain.on('shell:activate-home', (event) => {
    AppWindow.fromShell(event.sender)?.activateHome();
  });
  ipcMain.on('shell:activate-tab', (event, id: string) => {
    AppWindow.fromShell(event.sender)?.activateTab(id);
  });
  ipcMain.on('shell:close-tab', (event, id: string) => {
    AppWindow.fromShell(event.sender)?.closeTab(id);
  });
  ipcMain.on('shell:new-tab', (event) => {
    AppWindow.fromShell(event.sender)?.openEditorTab();
  });
  ipcMain.on('shell:open-file', (event) => {
    const appWindow = AppWindow.fromShell(event.sender);
    if (appWindow) openDocument(appWindow);
  });

  ipcMain.handle('recent:list', () => listRecentFiles());
  ipcMain.on('recent:open', async (event, filePath: string) => {
    const appWindow = AppWindow.fromShell(event.sender);
    if (appWindow && (await isRecentFile(filePath))) {
      openDocumentPath(appWindow, filePath);
    }
  });
  ipcMain.on('recent:show-menu', async (event, filePath: string) => {
    const appWindow = AppWindow.fromShell(event.sender);
    if (!appWindow || !(await isRecentFile(filePath))) return;
    Menu.buildFromTemplate([
      {
        label:
          process.platform === 'darwin' ? 'Show in Finder' : 'Show in Folder',
        click: () => shell.showItemInFolder(filePath),
      },
      {
        label: 'Remove from Recent',
        click: () => removeRecentFile(filePath),
      },
    ]).popup({ window: appWindow.window });
  });
  onRecentFilesChange(() => {
    for (const appWindow of AppWindow.all()) {
      appWindow.sendToShell('recent:changed');
    }
  });

  ipcMain.on('document:open-paths', async (event, filePaths: string[]) => {
    const appWindow = AppWindow.fromWebContents(event.sender);
    if (!appWindow) return;
    for (const filePath of filePaths) {
      await openDocumentPath(appWindow, filePath);
    }
  });

  isAppReady = true;
  createWindow();
  const initialFilePaths = [
    ...pendingFilePaths.splice(0),
    ...getFilePathsFromArgv(process.argv, process.cwd()),
  ];
  if (initialFilePaths.length > 0) openFilePaths(initialFilePaths);
  app.on('activate', () => {
    if (BaseWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

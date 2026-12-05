import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type BaseWindow, dialog, type WebContents } from 'electron';

import { addRecentFile } from './recent-files';

export interface DocumentContent {
  content: string;
  historyId: string;
}

const CONTENT_REQUEST_TIMEOUT_MS = 10_000;

let nextContentRequestId = 0;
const pendingContentRequests = new Map<
  number,
  (content: DocumentContent | undefined) => void
>();

/** Resolves a request sent by DocumentSession.requestContent. */
export const resolveContentRequest = (
  requestId: number,
  content: DocumentContent,
) => {
  pendingContentRequests.get(requestId)?.(content);
};

const normalizeSavePath = async (filePath: string) => {
  try {
    return await realpath(filePath);
  } catch {
    try {
      return path.join(
        await realpath(path.dirname(filePath)),
        path.basename(filePath),
      );
    } catch {
      return path.resolve(filePath);
    }
  }
};

const hasOtherSessionWithPath = (
  targetPath: string,
  exclude: DocumentSession,
) => {
  for (const session of sessions.values()) {
    if (
      session !== exclude &&
      !session.webContents.isDestroyed() &&
      session.getFilePath() === targetPath
    ) {
      return true;
    }
  }
  return false;
};

/**
 * State of one document opened in one renderer (webContents): file path and
 * the undo/redo history cursors used for dirty tracking.
 */
export class DocumentSession {
  private _filePath: string | undefined;
  private currentHistoryId: string | undefined;
  private savedHistoryId: string | undefined;

  constructor(
    readonly webContents: WebContents,
    private readonly onChange: (session: DocumentSession) => void,
  ) {}

  getFilePath() {
    return this._filePath;
  }

  getFileName() {
    return this._filePath ? path.basename(this._filePath) : 'Untitled';
  }

  isDirty() {
    return (
      this.currentHistoryId !== undefined &&
      this.currentHistoryId !== this.savedHistoryId
    );
  }

  getTitle() {
    return this.isDirty() ? `${this.getFileName()} *` : this.getFileName();
  }

  /** The history baseline is reset until the renderer reports it via markLoaded. */
  open(filePath: string) {
    this._filePath = filePath;
    this.currentHistoryId = undefined;
    this.savedHistoryId = undefined;
    this.onChange(this);
  }

  markLoaded(historyId: string) {
    this.currentHistoryId = historyId;
    this.savedHistoryId = historyId;
    this.onChange(this);
  }

  setHistoryId(historyId: string) {
    this.currentHistoryId = historyId;
    this.onChange(this);
  }

  /** Asks the renderer for the document and saves it. Resolves false if not saved. */
  async save(window: BaseWindow, saveAs = false) {
    const doc = await this.requestContent();
    if (!doc) return false;
    return (
      (await this.saveContent(window, doc.content, doc.historyId, saveAs)) !==
      null
    );
  }

  /** Resolves the saved path, or null if canceled or saving failed. */
  async saveContent(
    window: BaseWindow,
    content: string,
    historyId: string,
    saveAs: boolean,
  ) {
    let filePath = this._filePath;
    if (!filePath || saveAs) {
      const result = await dialog.showSaveDialog(window, {
        defaultPath: filePath ?? 'design.suika',
        filters: [{ name: 'Suika document', extensions: ['suika'] }],
      });
      if (result.canceled || !result.filePath) return null;
      filePath = result.filePath;
      const targetPath = await normalizeSavePath(filePath);
      if (hasOtherSessionWithPath(targetPath, this)) {
        if (!window.isDestroyed()) {
          await dialog.showMessageBox(window, {
            type: 'error',
            message: `Cannot overwrite "${path.basename(filePath)}".`,
            detail:
              'This file is already open in another tab. Close that tab first or choose a different file name.',
          });
        }
        return null;
      }
    }
    try {
      await writeFile(filePath, content, 'utf8');
      this._filePath = await realpath(filePath);
    } catch (error) {
      if (!window.isDestroyed()) {
        await dialog.showMessageBox(window, {
          type: 'error',
          message: `Could not save "${path.basename(filePath)}".`,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
      return null;
    }
    this.savedHistoryId = historyId;
    this.onChange(this);
    addRecentFile(this._filePath);
    return this._filePath;
  }

  /**
   * Resolves undefined if the renderer is not ready, is destroyed/crashed, or
   * does not reply before the timeout.
   */
  private requestContent() {
    return new Promise<DocumentContent | undefined>((resolve) => {
      if (this.webContents.isDestroyed() || this.savedHistoryId === undefined) {
        return resolve(undefined);
      }

      const requestId = ++nextContentRequestId;
      let settled = false;
      const handleAbort = () => settle(undefined);
      const timer = setTimeout(handleAbort, CONTENT_REQUEST_TIMEOUT_MS);
      const settle = (content: DocumentContent | undefined) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pendingContentRequests.delete(requestId);
        this.webContents.off('destroyed', handleAbort);
        this.webContents.off('render-process-gone', handleAbort);
        resolve(content);
      };
      pendingContentRequests.set(requestId, settle);
      this.webContents.once('destroyed', handleAbort);
      this.webContents.once('render-process-gone', handleAbort);
      this.webContents.send('document:content-request', requestId);
    });
  }
}

const sessions = new Map<number, DocumentSession>();

export const createDocumentSession = (
  webContents: WebContents,
  onChange: (session: DocumentSession) => void,
) => {
  const session = new DocumentSession(webContents, onChange);
  const id = webContents.id;
  sessions.set(id, session);
  webContents.once('destroyed', () => sessions.delete(id));
  return session;
};

export const getDocumentSession = (webContents: WebContents) =>
  sessions.get(webContents.id);

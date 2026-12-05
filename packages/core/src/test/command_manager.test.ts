/// <reference types="jest" />

import {
  BaseCommand,
  CommandManager,
  MacroCmd,
  SelectCmd,
  SwitchCurrentCanvasCmd,
} from '../commands';
import { type SuikaEditor } from '../editor';

class DummyDocCmd extends BaseCommand {
  redo() {}
  undo() {}
}

const createMockEditor = () =>
  ({
    render: jest.fn(),
    selectedElements: {
      setItemsById: jest.fn(),
    },
    doc: {
      setCurrentCanvas: jest.fn(),
    },
  } as unknown as SuikaEditor);

describe('CommandManager.getCurrentHistoryId', () => {
  test('ignores SelectCmd and SwitchCurrentCanvasCmd when tracking document history', () => {
    const editor = createMockEditor();
    const cm = new CommandManager(editor);
    const rootId = cm.getCurrentHistoryId();

    cm.pushCommand(
      new SelectCmd('select', editor, {
        items: new Set(['1']),
        prevItems: new Set(),
      }),
    );
    expect(cm.getCurrentHistoryId()).toBe(rootId);

    cm.pushCommand(
      new SwitchCurrentCanvasCmd('switch canvas', editor, {
        id: 'canvas-2',
        prevId: 'canvas-1',
      }),
    );
    expect(cm.getCurrentHistoryId()).toBe(rootId);

    const editCmd = new DummyDocCmd('edit');
    cm.pushCommand(editCmd);
    expect(cm.getCurrentHistoryId()).toBe(editCmd.id);

    cm.pushCommand(
      new SelectCmd('select again', editor, {
        items: new Set(['2']),
        prevItems: new Set(['1']),
      }),
    );
    expect(cm.getCurrentHistoryId()).toBe(editCmd.id);

    // Undo SelectCmd -> still at editCmd
    cm.undo();
    expect(cm.getCurrentHistoryId()).toBe(editCmd.id);

    // Undo editCmd -> back to rootId (skipping earlier non-document commands)
    cm.undo();
    expect(cm.getCurrentHistoryId()).toBe(rootId);

    // Redo editCmd -> back to editCmd
    cm.redo();
    expect(cm.getCurrentHistoryId()).toBe(editCmd.id);
  });

  test('MacroCmd derives isDocumentChange from sub-commands', () => {
    const editor = createMockEditor();
    const cm = new CommandManager(editor);
    const rootId = cm.getCurrentHistoryId();

    const nonDocMacro = new MacroCmd('non-doc macro', [
      new SelectCmd('select', editor, {
        items: new Set(['1']),
        prevItems: new Set(),
      }),
      new SwitchCurrentCanvasCmd('switch', editor, {
        id: 'canvas-2',
        prevId: 'canvas-1',
      }),
    ]);
    expect(nonDocMacro.isDocumentChange).toBe(false);
    cm.pushCommand(nonDocMacro);
    expect(cm.getCurrentHistoryId()).toBe(rootId);

    const docMacro = new MacroCmd('doc macro', [
      new SelectCmd('select', editor, {
        items: new Set(['2']),
        prevItems: new Set(['1']),
      }),
      new DummyDocCmd('edit'),
    ]);
    expect(docMacro.isDocumentChange).toBe(true);
    cm.pushCommand(docMacro);
    expect(cm.getCurrentHistoryId()).toBe(docMacro.id);
  });
});

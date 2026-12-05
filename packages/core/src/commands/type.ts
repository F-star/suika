export interface ICommand {
  readonly id: string;
  readonly isDocumentChange: boolean;
  desc: string;
  redo: () => void;
  undo: () => void;
}

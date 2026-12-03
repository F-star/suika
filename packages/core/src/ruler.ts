import { type SuikaEditor } from './editor';

export class Ruler {
  visible = false;

  constructor(private editor: SuikaEditor) {}

  open() {
    this.visible = true;
    this.editor.render();
  }

  close() {
    this.visible = false;
    this.editor.render();
  }
}

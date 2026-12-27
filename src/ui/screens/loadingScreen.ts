/** Shown while the 3D part is still on its way: a line of text and a way back. */
import { PadNavigator, readPad } from '../../input/padNav';
import { el } from './dom';

export class LoadingScreen {
  private frame = 0;
  private nav = new PadNavigator();

  constructor(private readonly root: HTMLElement) {}

  show(text: string, cancel: () => void): void {
    const leave = () => {
      this.hide();
      cancel();
    };
    const button = el('button', { key: 'loading:cancel', text: '返回整備庫', onClick: leave });
    // An Enter still held from the sortie button must not auto-repeat into cancel.
    button.addEventListener('keydown', (e) => {
      if (e.repeat && e.key === 'Enter') e.preventDefault();
    });
    this.root.replaceChildren(el('p', { text }), button);
    this.root.hidden = false;
    button.focus();
    this.nav = new PadNavigator();
    const poll = () => {
      if (this.nav.sample(readPad()).includes('back')) return leave();
      this.frame = requestAnimationFrame(poll);
    };
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(poll);
  }

  hide(): void {
    cancelAnimationFrame(this.frame);
    this.root.hidden = true;
  }
}

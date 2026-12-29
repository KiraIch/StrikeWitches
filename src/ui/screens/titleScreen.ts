/** Title screen: one button, which also unlocks audio. Original name and no artwork. */
import { needsHomeScreenHint } from '../../app/fullscreen';
import { PadNavigator, readPad } from '../../input/padNav';
import { el } from './dom';

export class TitleScreen {
  private frame = 0;
  private readonly nav = new PadNavigator();

  constructor(
    private readonly root: HTMLElement,
    private readonly start: () => void,
  ) {}

  show(): void {
    const button = el('button', { key: 'start', text: '開始遊戲', onClick: () => this.done() });
    this.root.replaceChildren(
      el('h1', { text: 'Witches Squadron' }),
      el('p', { text: '空域防衛作戰・同人非官方作品' }),
      button,
      ...(needsHomeScreenHint() ? [el('p', { text: '全螢幕遊玩：Safari「分享」→「加入主畫面」，再從主畫面開啟（主畫面版的進度與 Safari 分開）' })] : []),
    );
    this.root.hidden = false;
    button.focus();
    const poll = () => {
      const actions = this.nav.sample(readPad());
      if (actions.includes('accept') || actions.includes('start')) return this.done();
      this.frame = requestAnimationFrame(poll);
    };
    this.frame = requestAnimationFrame(poll);
  }

  private done(): void {
    cancelAnimationFrame(this.frame);
    this.root.hidden = true;
    this.start();
  }
}

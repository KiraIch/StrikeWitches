/** The 3D view of a flight unit (or character + flight units) in the side panel. */
import type { VrmFitConfig } from '../../core/types';
import { el } from './dom';

export interface UnitView {
  show(visualId: string): void;
  showCharacter?(characterVisualId: string, strikerVisualId: string): void;
  updateVrmFit?(characterVisualId: string, fit: VrmFitConfig): void;
  dispose(): void;
}

/** Resolves to null where the browser cannot draw in 3D. */
export type OpenUnitView = (canvas: HTMLCanvasElement) => Promise<UnitView | null>;

/**
 * Keeps at most one view open, and only while a unit is shown. `box` stays hidden until the view draws,
 * so a browser without WebGL never sees an empty frame.
 */
export class UnitViewer {
  readonly box = el('div', { class: 'hg-unit-view' });
  private view: UnitView | null = null;
  private visualId: string | null = null;
  private characterVisualId: string | null = null;
  /** Bumped by every open and close, so a late arrival can tell that nobody waits for it. */
  private turn = 0;
  private pending = false;
  private unsupported = false;

  constructor(private readonly open: OpenUnitView) {
    this.box.hidden = true;
  }

  /** Null closes the view and gives its context back. */
  show(visualId: string | null): void {
    if (!visualId) return this.close();
    this.visualId = visualId;
    this.characterVisualId = null;
    if (this.view) this.view.show(visualId);
    else if (!this.pending && !this.unsupported) this.start();
  }

  /** Displays a character (procedural or live VRM override) wearing a pair of procedural strikers. */
  showCharacter(characterVisualId: string, strikerVisualId: string): void {
    this.characterVisualId = characterVisualId;
    this.visualId = strikerVisualId;
    if (this.view) {
      if (this.view.showCharacter) this.view.showCharacter(characterVisualId, strikerVisualId);
      else this.view.show(strikerVisualId);
    } else if (!this.pending && !this.unsupported) this.start();
  }

  /** Live-updates VRM fit overrides without recreating the turntable view. */
  updateVrmFit(characterVisualId: string, fit: VrmFitConfig): void {
    this.view?.updateVrmFit?.(characterVisualId, fit);
  }

  private start(): void {
    const turn = ++this.turn;
    this.pending = true;
    // A lost context cannot be used again, so each opening gets its own canvas.
    const canvas = el('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '左右飛行腳的 3D 預覽，可左右拖曳旋轉');
    this.open(canvas).then(
      (view) => {
        if (turn !== this.turn) return view?.dispose();
        this.pending = false;
        if (!view) {
          this.unsupported = true;
          return;
        }
        this.view = view;
        this.box.replaceChildren(canvas);
        this.box.hidden = false;
        if (this.characterVisualId && view.showCharacter) {
          view.showCharacter(this.characterVisualId, this.visualId!);
        } else {
          view.show(this.visualId!);
        }
      },
      // Left pending: the next opening tries again. A sortie reports the same failure to the player.
      (error: unknown) => console.warn('unit view not available', error),
    );
  }

  private close(): void {
    this.turn++;
    this.pending = false;
    this.visualId = null;
    this.characterVisualId = null;
    this.view?.dispose();
    this.view = null;
    this.box.replaceChildren();
    this.box.hidden = true;
  }
}

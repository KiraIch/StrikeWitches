/**
 * Client-side Hangar VRM preview & anti-clipping fit tuner.
 * Inspects a local `.vrm` file in memory, swaps it onto the turntable preview via a blob URL
 * (never touches disk or save data), and generates the matching CLI command & `vrmFit` JSON.
 */
import { inspectVrmBuffer, type VrmInspection } from '../../assets/vrmInspect';
import { characterUnitFolder } from '../../assets/vrmPath';
import type { AssetSource, CharacterData, VrmFitConfig } from '../../core/types';
import { el } from './dom';

export interface VrmPreviewCallbacks {
  onOverride(characterVisualId: string, source: AssetSource | null): void;
  onFitChange(characterVisualId: string, fit: VrmFitConfig): void;
  onChanged(): void;
}

interface PreviewState {
  characterId: string;
  visualId: string;
  fileName: string;
  objectUrl: string;
  inspection: VrmInspection;
}

const DEFAULT_FIT: Required<VrmFitConfig> = {
  heightM: 1.55,
  strikerScale: 1.0,
  strikerClearance: 1.12,
  strikerOffsetY: 0.0,
  strikerOffsetZ: 0.0,
  legSpreadDeg: 0,
  hideFeet: false,
};

function compactFit(fit: Required<VrmFitConfig>): VrmFitConfig {
  const out: VrmFitConfig = {};
  if (Math.abs(fit.heightM - DEFAULT_FIT.heightM) > 1e-4) out.heightM = Number(fit.heightM.toFixed(2));
  if (Math.abs(fit.strikerScale - DEFAULT_FIT.strikerScale) > 1e-4) out.strikerScale = Number(fit.strikerScale.toFixed(2));
  if (Math.abs(fit.strikerClearance - DEFAULT_FIT.strikerClearance) > 1e-4) out.strikerClearance = Number(fit.strikerClearance.toFixed(2));
  if (Math.abs(fit.strikerOffsetY) > 1e-4) out.strikerOffsetY = Number(fit.strikerOffsetY.toFixed(2));
  if (Math.abs(fit.strikerOffsetZ) > 1e-4) out.strikerOffsetZ = Number(fit.strikerOffsetZ.toFixed(2));
  if (fit.legSpreadDeg > 0) out.legSpreadDeg = Math.round(fit.legSpreadDeg);
  if (fit.hideFeet) out.hideFeet = true;
  return out;
}

function buildCliCommand(characterId: string, fileName: string, fit: Required<VrmFitConfig>): string {
  const parts = [`npm run import-vrm -- --character ${characterId} --file "${fileName}"`];
  const c = compactFit(fit);
  if (c.heightM !== undefined) parts.push(`--height ${c.heightM}`);
  if (c.strikerScale !== undefined) parts.push(`--scale ${c.strikerScale}`);
  if (c.strikerClearance !== undefined) parts.push(`--clearance ${c.strikerClearance}`);
  if (c.strikerOffsetY !== undefined) parts.push(`--offset-y ${c.strikerOffsetY}`);
  if (c.strikerOffsetZ !== undefined) parts.push(`--offset-z ${c.strikerOffsetZ}`);
  if (c.legSpreadDeg !== undefined) parts.push(`--leg-spread ${c.legSpreadDeg}`);
  if (c.hideFeet) parts.push('--hide-feet');
  return parts.join(' ');
}

export class VrmPreviewPanel {
  open = false;
  private active: PreviewState | null = null;
  private fit: Required<VrmFitConfig> = { ...DEFAULT_FIT };
  private status = '';

  constructor(private readonly callbacks: VrmPreviewCallbacks) {}

  isPreviewing(characterId: string): boolean {
    return this.active?.characterId === characterId;
  }

  get hasActivePreview(): boolean {
    return this.active !== null;
  }

  get activeCharacterId(): string | null {
    return this.active?.characterId ?? null;
  }

  toggle(): void {
    this.open = !this.open;
    this.callbacks.onChanged();
  }

  clear(): void {
    if (this.active) {
      this.callbacks.onOverride(this.active.visualId, null);
      URL.revokeObjectURL(this.active.objectUrl);
      this.active = null;
    }
    this.status = '';
    this.callbacks.onChanged();
  }

  private async pickFile(character: CharacterData, file: File): Promise<void> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const inspection = inspectVrmBuffer(bytes);
    if (!inspection.valid) {
      this.status = `無法預覽：${inspection.errors.join('；')}`;
      this.callbacks.onChanged();
      return;
    }
    if (this.active) {
      this.callbacks.onOverride(this.active.visualId, null);
      URL.revokeObjectURL(this.active.objectUrl);
    }
    const objectUrl = URL.createObjectURL(file);
    this.active = {
      characterId: character.id,
      visualId: character.visualId,
      fileName: file.name,
      objectUrl,
      inspection,
    };
    this.open = true;
    this.status = '';
    this.callbacks.onOverride(character.visualId, {
      url: objectUrl,
      format: 'vrm',
      scale: 1,
      rotationDeg: [0, 0, 0],
      anchors: {},
      vrmFit: compactFit(this.fit),
    });
    this.callbacks.onChanged();
  }

  render(character: CharacterData): HTMLElement {
    const isCurrent = this.active?.characterId === character.id;
    const unit = characterUnitFolder(character.unit);
    const bar = el(
      'div',
      { class: 'hg-vrm-bar' },
      el('button', {
        pressed: this.open,
        text: this.open ? '收合 VRM 預覽' : '預覽 VRM',
        onClick: () => this.toggle(),
      }),
      ...(isCurrent
        ? [
            el('button', {
              text: '清除預覽',
              onClick: () => this.clear(),
            }),
          ]
        : []),
    );

    if (!this.open) return el('div', { class: 'hg-vrm-wrap' }, bar);

    const fileInput = el('input', { class: 'hg-vrm-file' });
    fileInput.type = 'file';
    fileInput.accept = '.vrm';
    fileInput.setAttribute('aria-label', '選擇本機 VRM 檔案');
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) void this.pickFile(character, file);
    });

    const nodes: HTMLElement[] = [
      bar,
      el('div', { class: 'hg-vrm-panel' },
        el('div', { class: 'hg-note', text: `目標路徑：public/assets/characters/${unit}/${character.id}.vrm` }),
        fileInput,
      ),
    ];
    const panel = nodes[1]!;

    if (this.status) {
      panel.append(el('div', { class: 'hg-error', text: this.status }));
    }

    if (!isCurrent) {
      panel.append(
        el('div', { class: 'hg-note', text: '選擇本機 .vrm 檔案後，上方 3D 預覽將即時套用該角色與目前裝備的戰鬥腳（僅限預覽，不會寫入存檔）。' }),
      );
      return el('div', { class: 'hg-vrm-wrap' }, ...nodes);
    }

    const info = this.active!.inspection;
    panel.append(
      el('div', {
        class: 'hg-vrm-meta',
        text: `VRM ${info.version}｜${info.title ?? this.active!.fileName}${info.author ? `（${info.author}）` : ''}\n三角形 ${info.triangles.toLocaleString()}｜材質 ${info.materials}｜貼圖 ${info.textures}｜骨骼 ${info.humanoidBones.length}`,
      }),
    );
    for (const w of info.warnings) {
      panel.append(el('div', { class: 'hg-message', text: `⚠ ${w}` }));
    }

    const cmdBox = el('pre', { class: 'hg-vrm-code', text: buildCliCommand(character.id, this.active!.fileName, this.fit) });
    const jsonBox = el('pre', { class: 'hg-vrm-code', text: JSON.stringify(compactFit(this.fit), null, 2) });

    const refreshOutputs = () => {
      const fit = compactFit(this.fit);
      this.callbacks.onFitChange(character.visualId, fit);
      cmdBox.textContent = buildCliCommand(character.id, this.active!.fileName, this.fit);
      jsonBox.textContent = JSON.stringify(fit, null, 2);
    };

    const slider = (
      label: string,
      key: Exclude<keyof Required<VrmFitConfig>, 'hideFeet'>,
      min: number,
      max: number,
      step: number,
      suffix = '',
    ): HTMLElement => {
      const valueEl = el('span', { class: 'hg-vrm-val', text: `${this.fit[key].toFixed(step >= 1 ? 0 : 2)}${suffix}` });
      const input = el('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(this.fit[key]);
      input.setAttribute('aria-label', label);
      input.addEventListener('input', () => {
        const next = Number(input.value);
        this.fit[key] = next;
        valueEl.textContent = `${next.toFixed(step >= 1 ? 0 : 2)}${suffix}`;
        refreshOutputs();
      });
      return el('label', { class: 'hg-vrm-row' }, el('span', { text: label }), input, valueEl);
    };

    const hideFeetCheck = el('input');
    hideFeetCheck.type = 'checkbox';
    hideFeetCheck.checked = this.fit.hideFeet;
    hideFeetCheck.addEventListener('change', () => {
      this.fit.hideFeet = hideFeetCheck.checked;
      refreshOutputs();
    });

    panel.append(
      slider('身高', 'heightM', 1.0, 2.0, 0.01, 'm'),
      slider('戰鬥腳縮放', 'strikerScale', 0.6, 1.8, 0.01, '×'),
      slider('包覆間隙', 'strikerClearance', 1.0, 1.6, 0.01, '×'),
      slider('上下偏移', 'strikerOffsetY', -0.25, 0.25, 0.01, 'm'),
      slider('前後偏移', 'strikerOffsetZ', -0.15, 0.15, 0.01, 'm'),
      slider('張腿角度', 'legSpreadDeg', 0, 35, 1, '°'),
      el('label', { class: 'hg-vrm-check' }, hideFeetCheck, el('span', { text: '隱藏腳部/靴子網格（避免厚靴穿模）' })),
      el('div', { class: 'hg-vrm-bar' },
        el('button', {
          text: '重設參數',
          onClick: () => {
            this.fit = { ...DEFAULT_FIT };
            refreshOutputs();
            this.callbacks.onChanged();
          },
        }),
        el('button', {
          text: '複製 CLI 指令',
          onClick: () => {
            void navigator.clipboard?.writeText(cmdBox.textContent ?? '');
          },
        }),
      ),
      el('div', { class: 'hg-heading', text: 'CLI 匯入指令' }),
      cmdBox,
      el('div', { class: 'hg-heading', text: 'vrmFit JSON' }),
      jsonBox,
    );

    return el('div', { class: 'hg-vrm-wrap' }, ...nodes);
  }
}

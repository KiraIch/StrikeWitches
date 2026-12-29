/**
 * CLI tool to inspect, import, validate, list, and remove unit-organized VRM character models.
 *
 * Examples:
 *   npm run import-vrm -- --list
 *   npm run import-vrm -- --character miyafuji_yoshika --file ~/Downloads/yoshika.vrm
 *   npm run import-vrm -- --character miyafuji_yoshika --file ./yoshika.vrm --scale 1.05 --clearance 1.15 --dry-run
 *   npm run import-vrm -- --validate
 *   npm run import-vrm -- --remove --character miyafuji_yoshika
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectVrmBuffer, type VrmInspection } from '../src/assets/vrmInspect';
import { characterUnitFolder, characterVrmPath } from '../src/assets/vrmPath';
import type { AssetData, CharacterData, VrmFitConfig } from '../src/core/types';

export interface CharacterVrmStatus {
  id: string;
  displayName: string;
  unit: string;
  relPath: string;
  fileExists: boolean;
  registered: boolean;
  registeredUrl: string | null;
}

export interface ImportOptions {
  characterId: string;
  filePath: string;
  dryRun?: boolean;
  scale?: number;
  vrmFit?: VrmFitConfig;
}

export interface ImportResult {
  characterId: string;
  unit: string;
  relPath: string;
  destPath: string;
  inspection: VrmInspection;
  dryRun: boolean;
  source: NonNullable<AssetData['source']>;
}

interface JsonFile<T> {
  schemaVersion: number;
  items: T[];
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const writeJson = (path: string, value: unknown): void => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

function cleanVrmFit(fit?: VrmFitConfig): VrmFitConfig | undefined {
  if (!fit) return undefined;
  const out: VrmFitConfig = {};
  if (fit.heightM !== undefined) out.heightM = fit.heightM;
  if (fit.strikerScale !== undefined) out.strikerScale = fit.strikerScale;
  if (fit.strikerClearance !== undefined) out.strikerClearance = fit.strikerClearance;
  if (fit.strikerOffsetY !== undefined) out.strikerOffsetY = fit.strikerOffsetY;
  if (fit.strikerOffsetZ !== undefined) out.strikerOffsetZ = fit.strikerOffsetZ;
  if (fit.legSpreadDeg !== undefined) out.legSpreadDeg = fit.legSpreadDeg;
  if (fit.hideFeet === true) out.hideFeet = true;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function listVrmStatus(rootDir: string): CharacterVrmStatus[] {
  const characters = readJson<JsonFile<CharacterData>>(join(rootDir, 'data', 'characters.json')).items;
  const assets = readJson<JsonFile<AssetData>>(join(rootDir, 'data', 'assets.json')).items;
  const assetById = new Map(assets.map((a) => [a.id, a]));

  return characters.map((c) => {
    const unit = characterUnitFolder(c.unit);
    const relPath = characterVrmPath(c.unit, c.id);
    const absPath = join(rootDir, 'public', 'assets', relPath);
    const asset = assetById.get(c.visualId);
    const registered = asset?.source?.format === 'vrm';
    return {
      id: c.id,
      displayName: c.displayName,
      unit,
      relPath,
      fileExists: existsSync(absPath),
      registered,
      registeredUrl: registered ? (asset?.source?.url ?? null) : null,
    };
  });
}

export function importVrmToProject(rootDir: string, options: ImportOptions): ImportResult {
  const charactersFile = join(rootDir, 'data', 'characters.json');
  const assetsFile = join(rootDir, 'data', 'assets.json');
  const characters = readJson<JsonFile<CharacterData>>(charactersFile).items;
  const assetsDoc = readJson<JsonFile<AssetData>>(assetsFile);

  const character = characters.find((c) => c.id === options.characterId);
  if (!character) {
    throw new Error(`找不到角色 ID：${options.characterId}`);
  }

  const srcAbs = resolve(options.filePath);
  if (!existsSync(srcAbs)) {
    throw new Error(`找不到 VRM 檔案：${srcAbs}`);
  }

  const bytes = new Uint8Array(readFileSync(srcAbs));
  const inspection = inspectVrmBuffer(bytes);
  if (!inspection.valid) {
    throw new Error(`VRM 驗證失敗：\n- ${inspection.errors.join('\n- ')}`);
  }

  const unit = characterUnitFolder(character.unit);
  const relPath = characterVrmPath(character.unit, character.id);
  const destDir = join(rootDir, 'public', 'assets', 'characters', unit);
  const destPath = join(destDir, `${character.id}.vrm`);

  const asset = assetsDoc.items.find((a) => a.id === character.visualId);
  if (!asset) {
    throw new Error(`data/assets.json 中找不到視覺條目：${character.visualId}`);
  }

  const vrmFit = cleanVrmFit(options.vrmFit);
  const source: NonNullable<AssetData['source']> = {
    url: relPath,
    format: 'vrm',
    scale: options.scale ?? 1,
    rotationDeg: [0, 0, 0],
    anchors: {},
    ...(vrmFit ? { vrmFit } : {}),
  };

  if (!options.dryRun) {
    mkdirSync(destDir, { recursive: true });
    if (srcAbs !== resolve(destPath)) {
      copyFileSync(srcAbs, destPath);
    }
    asset.source = source;
    writeJson(assetsFile, assetsDoc);
  }

  return {
    characterId: character.id,
    unit,
    relPath,
    destPath,
    inspection,
    dryRun: Boolean(options.dryRun),
    source,
  };
}

export function removeVrmFromProject(
  rootDir: string,
  characterId: string,
  deleteFile = false,
): { characterId: string; relPath: string; fileDeleted: boolean; hadSource: boolean } {
  const characters = readJson<JsonFile<CharacterData>>(join(rootDir, 'data', 'characters.json')).items;
  const assetsFile = join(rootDir, 'data', 'assets.json');
  const assetsDoc = readJson<JsonFile<AssetData>>(assetsFile);

  const character = characters.find((c) => c.id === characterId);
  if (!character) {
    throw new Error(`找不到角色 ID：${characterId}`);
  }

  const asset = assetsDoc.items.find((a) => a.id === character.visualId);
  if (!asset) {
    throw new Error(`data/assets.json 中找不到視覺條目：${character.visualId}`);
  }

  const hadSource = asset.source !== null;
  asset.source = null;
  writeJson(assetsFile, assetsDoc);

  const relPath = characterVrmPath(character.unit, character.id);
  const destPath = join(rootDir, 'public', 'assets', relPath);
  let fileDeleted = false;
  if (deleteFile && existsSync(destPath)) {
    unlinkSync(destPath);
    fileDeleted = true;
  }

  return { characterId, relPath, fileDeleted, hadSource };
}

export interface ValidateVrmEntryResult {
  assetId: string;
  url: string;
  ok: boolean;
  errors: string[];
  warnings: string[];
  inspection?: VrmInspection;
}

export function validateRegisteredVrms(rootDir: string): ValidateVrmEntryResult[] {
  const characters = readJson<JsonFile<CharacterData>>(join(rootDir, 'data', 'characters.json')).items;
  const assets = readJson<JsonFile<AssetData>>(join(rootDir, 'data', 'assets.json')).items;
  const charByVisual = new Map(characters.map((c) => [c.visualId, c]));
  const results: ValidateVrmEntryResult[] = [];

  for (const asset of assets) {
    if (asset.source?.format !== 'vrm') continue;
    const url = asset.source.url;
    const errors: string[] = [];
    const warnings: string[] = [];
    const owner = charByVisual.get(asset.id);
    if (owner) {
      const expected = characterVrmPath(owner.unit, owner.id);
      if (url !== expected) {
        warnings.push(`路徑未符合航空團資料夾規則（預期 ${expected}，實際 ${url}）`);
      }
    }
    const absPath = join(rootDir, 'public', 'assets', url);
    if (!existsSync(absPath)) {
      errors.push(`找不到檔案：public/assets/${url}`);
      results.push({ assetId: asset.id, url, ok: false, errors, warnings });
      continue;
    }
    const inspection = inspectVrmBuffer(new Uint8Array(readFileSync(absPath)));
    errors.push(...inspection.errors);
    warnings.push(...inspection.warnings);
    results.push({ assetId: asset.id, url, ok: errors.length === 0, errors, warnings, inspection });
  }
  return results;
}

export interface ParsedArgs {
  list: boolean;
  validate: boolean;
  remove: boolean;
  deleteFile: boolean;
  dryRun: boolean;
  character?: string;
  file?: string;
  scale?: number;
  vrmFit: VrmFitConfig;
  help: boolean;
}

const parseNum = (flag: string, value: string | undefined): number => {
  const n = Number(value);
  if (value === undefined || !Number.isFinite(n)) throw new Error(`${flag} 需要有效的數值`);
  return n;
};

export function parseCliArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {
    list: false,
    validate: false,
    remove: false,
    deleteFile: false,
    dryRun: false,
    vrmFit: {},
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    switch (arg) {
      case '--list':
      case '-l':
        out.list = true;
        break;
      case '--validate':
        out.validate = true;
        break;
      case '--remove':
        out.remove = true;
        break;
      case '--delete-file':
        out.deleteFile = true;
        break;
      case '--dry-run':
        out.dryRun = true;
        break;
      case '--help':
      case '-h':
        out.help = true;
        break;
      case '--character':
        out.character = argv[++i];
        break;
      case '--file':
        out.file = argv[++i];
        break;
      case '--scale':
        out.vrmFit.strikerScale = parseNum('--scale', argv[++i]);
        break;
      case '--model-scale':
        out.scale = parseNum('--model-scale', argv[++i]);
        break;
      case '--height':
        out.vrmFit.heightM = parseNum('--height', argv[++i]);
        break;
      case '--clearance':
        out.vrmFit.strikerClearance = parseNum('--clearance', argv[++i]);
        break;
      case '--offset-y':
        out.vrmFit.strikerOffsetY = parseNum('--offset-y', argv[++i]);
        break;
      case '--offset-z':
        out.vrmFit.strikerOffsetZ = parseNum('--offset-z', argv[++i]);
        break;
      case '--leg-spread':
        out.vrmFit.legSpreadDeg = parseNum('--leg-spread', argv[++i]);
        break;
      case '--hide-feet':
        out.vrmFit.hideFeet = true;
        break;
      default:
        throw new Error(`未知參數：${arg}`);
    }
  }
  return out;
}

function printUsage(): void {
  console.log(`用法：
  npm run import-vrm -- --list
  npm run import-vrm -- --character <id> --file <path.vrm> [選項]
  npm run import-vrm -- --validate
  npm run import-vrm -- --remove --character <id> [--delete-file]

選項：
  --height <m>         正規化站立身高（預設 1.55）
  --scale <mul>        戰鬥腳額外縮放倍率（預設 1.0）
  --clearance <mul>    戰鬥腳包覆小腿間隙倍率（預設 1.12）
  --offset-y <m>       戰鬥腳沿小腿骨軸上下偏移
  --offset-z <m>       戰鬥腳前後偏移（+背側 / -前側）
  --leg-spread <deg>   最小張腿角度（度）
  --hide-feet          隱藏偵測到的腳/靴網格以防止厚靴穿模
  --model-scale <mul>  AssetSource.scale（預設 1）
  --dry-run            只執行檢查，不複製檔案或修改 data/assets.json`);
}

function printList(rootDir: string): void {
  const rows = listVrmStatus(rootDir);
  const byUnit = new Map<string, CharacterVrmStatus[]>();
  for (const row of rows) {
    byUnit.set(row.unit, [...(byUnit.get(row.unit) ?? []), row]);
  }
  const units = [...byUnit.keys()].sort();
  let vrmCount = 0;
  for (const unit of units) {
    const group = byUnit.get(unit)!;
    console.log(`\n[${unit}] (${group.length} 名)`);
    for (const r of group) {
      if (r.registered) vrmCount += 1;
      const fileFlag = r.fileExists ? '檔案:✓' : '檔案:—';
      const regFlag = r.registered ? '註冊:✓' : '註冊:—';
      console.log(`  ${r.id.padEnd(24)} ${r.displayName.padEnd(14)} ${fileFlag}  ${regFlag}  public/assets/${r.relPath}`);
    }
  }
  console.log(`\n合計：${rows.length} 名角色，已註冊 VRM：${vrmCount} 名。`);
}

function runCli(): void {
  const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const scriptArgIdx = process.argv.findIndex((a, i) => i >= 1 && a.endsWith('import-vrm.ts'));
  const rawArgs = scriptArgIdx >= 0 ? process.argv.slice(scriptArgIdx + 1) : process.argv.slice(2);
  const args = parseCliArgs(rawArgs);

  if (args.help || (!args.list && !args.validate && !args.remove && !args.character && !args.file)) {
    printUsage();
    return;
  }

  if (args.list) {
    printList(rootDir);
    return;
  }

  if (args.validate) {
    const results = validateRegisteredVrms(rootDir);
    if (results.length === 0) {
      console.log('目前沒有任何已註冊的 VRM 角色模型（全部使用程式生成模型）。');
      return;
    }
    let failed = 0;
    for (const r of results) {
      const status = r.ok ? '✓' : '✗';
      console.log(`${status} ${r.assetId} -> ${r.url}`);
      for (const w of r.warnings) console.warn(`  warning: ${w}`);
      for (const e of r.errors) console.error(`  error: ${e}`);
      if (!r.ok) failed += 1;
    }
    if (failed > 0) process.exit(1);
    console.log(`驗證完成：${results.length} 個 VRM 項目全部通過。`);
    return;
  }

  if (args.remove) {
    if (!args.character) throw new Error('--remove 需要搭配 --character <id>');
    const res = removeVrmFromProject(rootDir, args.character, args.deleteFile);
    console.log(`已移除 ${res.characterId} 的 VRM 註冊（恢復程式生成模型）。`);
    if (res.fileDeleted) {
      console.log(`已刪除檔案：public/assets/${res.relPath}`);
    } else {
      console.log(`提示：public/assets/${res.relPath} 若仍存在未被刪除，可加上 --delete-file 一併清除。`);
    }
    console.log('下一步：執行 npm run validate-data');
    return;
  }

  if (!args.character || !args.file) {
    throw new Error('匯入模式需要同時指定 --character <id> 與 --file <path.vrm>');
  }

  const res = importVrmToProject(rootDir, {
    characterId: args.character,
    filePath: args.file,
    dryRun: args.dryRun,
    scale: args.scale,
    vrmFit: args.vrmFit,
  });
  const info = res.inspection;
  console.log(`${res.dryRun ? '[DRY RUN] ' : ''}VRM 驗證通過：${res.characterId}（單位 ${res.unit}）`);
  console.log(`  版本：VRM ${info.version}｜標題：${info.title ?? '(無)'}｜作者：${info.author ?? '(無)'}`);
  console.log(`  三角形：${info.triangles.toLocaleString()}｜材質：${info.materials}｜貼圖：${info.textures}｜骨骼：${info.humanoidBones.length}`);
  for (const w of info.warnings) console.warn(`  warning: ${w}`);
  if (res.dryRun) {
    console.log(`  （乾跑模式，未寫入檔案）目標路徑：public/assets/${res.relPath}`);
    console.log(`  預期 source 設定：${JSON.stringify(res.source, null, 2)}`);
  } else {
    console.log(`  已複製至：public/assets/${res.relPath}`);
    console.log(`  已更新 data/assets.json`);
    console.log('下一步：');
    console.log('  1. npm run validate-data');
    console.log('  2. 啟動 npm run dev 並在機庫「隊員」分頁預覽確認戰鬥腳無穿模');
  }
}

// Run only when executed directly as a CLI script (not when imported by unit tests).
const isMain = !process.env.VITEST && process.argv.some((a, i) => i >= 1 && a.endsWith('import-vrm.ts'));
if (isMain) {
  try {
    runCli();
  } catch (error) {
    console.error(`錯誤：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

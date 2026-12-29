// Adds refits, squadron and ace units, and unbuilt projects to data/strikers.json (docs/10).
// Usage: node tools/gen-variants.mjs   (re-runnable; run after gen-strikers.mjs)
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const json = (p) => JSON.parse(read(p));
const write = (p, s) => writeFileSync(new URL(p, root), s);

const doc = read('docs/10_variant_strikers_plan.md');
const rows = (name) =>
  doc.split('```' + name + '\n')[1].split('\n```')[0].split('\n').filter(Boolean).map((l) => l.split('|'));

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const CLASS = { R: 'refit', S: 'unit', A: 'ace', P: 'paper' };
const TIER_SUPPLY = [0, 600, 1200, 2200, 3400, 4800, 6400, 8500, 11000, 14000, 18000];
const PRICE = { refit: 0.45, unit: 0.5, ace: 0.6, paper: 1.6 };
const LOW = { L1: { ratio: 0.5, turnMul: 0.75 }, L2: { ratio: 0.55, turnMul: 0.6 } };
const GRADE = {
  A: { speedMul: 1.02, accelMul: 1.05, turnMul: 1.06, reqMul: 0.9 },
  S: { speedMul: 1.01, accelMul: 1.03, turnMul: 1.04, reqMul: 0.94 },
  T: { speedMul: 1, accelMul: 1.02, turnMul: 1.02, reqMul: 0.97 },
};
const NIGHT_RADAR = { lockRangeMul: 1.5, senseRangeM: 4500, senseCount: 4 };

const ENGINES = Object.fromEntries(
  rows('engines').map(([id, ...v]) => {
    const [heat, superHeat, cool, limit, chance, sec, speed, superMul, spool, wear] = v.map(Number);
    return [id, {
      heatPerSec: heat, superAccelHeatPerSec: superHeat, coolPerSec: cool, overheatThreshold: limit,
      faultChancePerSec: chance, faultDurationSec: sec, faultSpeedMul: speed, superAccelBonusMul: superMul,
      ...(spool ? { spoolSec: spool } : {}), ...(wear ? { wearPerFault: wear } : {}),
    }];
  }),
);

const cost = (tier, year, kind, jet) => {
  const full = TIER_SUPPLY[tier] + Math.max(0, year - 1935) * 60;
  const supplyPoints = Math.round((full * (jet ? 1.8 : PRICE[kind])) / 50) * 50;
  return { supplyPoints, coreSalvage: Math.max(1, Math.round(supplyPoints / (jet || kind === 'paper' ? 300 : 450))) };
};

const patches = new Map(rows('patches').map(([id, ...rest]) => [id, rest]));
const made = new Set([...rows('bases'), ...rows('units'), ...rows('variants')].map(([id]) => id));
const folds = new Map(rows('folds'));
// Units a previous run folded stay; every other variant is rebuilt from the tables.
// Units a side story lends (loanOnly) stand outside the tree: no tier, gate or price is rebuilt for them.
const lent = json('data/strikers.json').items.filter((s) => s.loanOnly);
const items = json('data/strikers.json').items.filter((s) => !s.loanOnly && !made.has(s.id) && (!s.variantClass || folds.has(s.id)));
const byId = new Map(items.map((s) => [s.id, s]));

for (const [id, [mission, engine, low, extra]] of patches) {
  const s = byId.get(id);
  Object.assign(s, JSON.parse(extra));
  if (mission !== '=') s.requiresMissionId = mission;
  if (engine !== '=') s.jetEngine = { ...ENGINES[engine] };
  if (low !== '=') s.lowSpeed = { ...LOW[low] };
}

const bonus = new Map();
for (const [id, grade, who, note, ...style] of rows('pilots')) {
  const extra = Object.fromEntries(
    ['boostCostMul', 'mpRegenMul', 'faultMul', 'searchMul'].flatMap((key, i) => ((style[i] ?? '-') === '-' ? [] : [[key, +style[i]]])),
  );
  bonus.set(id, [...(bonus.get(id) ?? []), { characterIds: who.split(','), note, ...GRADE[grade], ...extra }]);
}

const add = (s) => {
  if (byId.has(s.id)) throw new Error(`duplicate ${s.id}`);
  if (bonus.has(s.id)) s.pilotBonus = bonus.get(s.id);
  byId.set(s.id, s);
  items.push(s);
};

// `bases` are ordinary airframes the research files lack; `units` are unbuilt projects. Same columns.
for (const [table, variantClass] of [['bases'], ['units', 'paper']]) for (const row of rows(table)) {
  if (row.length !== 19) throw new Error(`${table}: ${row[0]} has ${row.length} fields`);
  const [id, displayName, nationality, category, pre, tier, year, spd, turn, thr, mass, pay, mul, boost, req, engine, low, mission] = row;
  const jet = category === 'jet' || category === 'rocket';
  add({
    id, displayName, nationality, category, year: +year, tier: +tier,
    massKg: +mass, thrustN: +thr, refPayloadKg: +pay, maxSpeedMps: +spd, turnRateDegPerSec: +turn,
    boostSpeedMul: +mul, boostMpPerSec: +boost, reqMpMax: +req, reqMpRegenPerSec: r1(req * 0.046),
    prerequisiteStrikerIds: [pre], requiresMissionId: mission === '-' ? null : mission,
    unlockCost: cost(+tier, +year, 'paper', jet), visualId: `vis.striker.v_${id}`, ...(variantClass ? { variantClass } : {}),
    ...(engine !== '=' ? { jetEngine: { ...ENGINES[engine] } } : {}),
    ...(low !== '=' ? { lowSpeed: { ...LOW[low] } } : {}),
    ...(nationality === 'suomus' ? { universalAffinity: true } : {}),
  });
}

for (const row of rows('variants')) {
  if (row.length !== 18) throw new Error(`variants: ${row[0]} has ${row.length} fields`);
  const [id, displayName, base, pre, tier, year, cls, cat, ...rest] = row;
  const [spd, turn, thr, mass, pay, boost] = rest.slice(0, 6).map(Number);
  const [engine, low, mission] = rest.slice(6);
  const m = byId.get(base);
  const kind = CLASS[cls];
  const category = cat === '=' ? m.category : cat;
  // Pistons use w1/w2 or their base's rules; every J engine is priced and fuelled as a jet.
  const jet = engine.startsWith('J') || category === 'jet' || category === 'rocket';
  const need = 1 + (1.1 * spd + 0.5 * thr + 0.35 * turn + 0.5 * pay) / 100;
  const { requiredCharacterTag: _tag, pilotBonus: _pilots, jetEngine, lowSpeed, ...inherited } = m;
  const own = kind !== 'refit' || category !== m.category;
  add({
    ...inherited,
    id, displayName, category, year: +year, tier: +tier,
    massKg: r1(m.massKg + mass),
    thrustN: Math.round((m.thrustN * (1 + thr / 100)) / 10) * 10,
    refPayloadKg: Math.max(5, m.refPayloadKg + pay),
    maxSpeedMps: r1(m.maxSpeedMps * (1 + spd / 100)),
    turnRateDegPerSec: Math.round(m.turnRateDegPerSec * (1 + turn / 100)),
    boostSpeedMul: jet ? Math.max(1.35, m.boostSpeedMul) : m.boostSpeedMul,
    boostMpPerSec: r1(clamp(m.boostMpPerSec * (1 + boost / 100), 2.5, 20)),
    reqMpMax: Math.min(190, Math.round(m.reqMpMax * need)),
    reqMpRegenPerSec: Math.min(8.5, r1(m.reqMpRegenPerSec * need)),
    prerequisiteStrikerIds: [pre === '=' ? base : pre],
    requiresMissionId: mission === '-' ? null : mission,
    unlockCost: cost(+tier, +year, kind, jet),
    visualId: own ? `vis.striker.v_${id}` : m.visualId,
    variantOf: base,
    variantClass: kind,
    ...(engine !== '=' ? { jetEngine: { ...ENGINES[engine] } } : jetEngine ? { jetEngine: { ...jetEngine } } : {}),
    ...(low !== '=' ? { lowSpeed: { ...LOW[low] } } : lowSpeed ? { lowSpeed: { ...lowSpeed } } : {}),
    ...(category === 'night' && !m.radar ? { radar: { ...NIGHT_RADAR } } : {}),
  });
}
for (const id of bonus.keys()) if (!byId.has(id)) throw new Error(`pilots: unknown ${id}`);

// ---- timeline: tiers, prerequisites and prices follow the years (docs/10 §11) ----------------------
for (const [id, year] of rows('years')) byId.get(id).year = +year;
for (const base of new Set(folds.values())) {
  delete byId.get(base).variantOf;
  delete byId.get(base).variantClass;
}
for (const [id, base] of folds) Object.assign(byId.get(id), { variantOf: base, variantClass: 'refit' });
const rootOf = (s) => (s.variantOf ? rootOf(byId.get(s.variantOf)) : s);
for (const s of items) if (s.variantOf) s.variantOf = rootOf(s).id;
const links = new Map(rows('links'));
for (const [id, pre] of links) byId.get(id).prerequisiteStrikerIds = [pre];

const NATIONS = [...new Set(items.map((s) => s.nationality))];
const prototypes = new Set(
  NATIONS.flatMap((n) => json(`docs/research/aircraft_${n}.json`)).filter((a) => a.prototype).map((a) => a.id),
);
const FIXED_TIER = { j7w1_shinden: 9 };
const yearTier = (y) => (y <= 1936 ? 1 : y <= 1938 ? 2 : y <= 1940 ? 3 : y <= 1942 ? 4 : y === 1943 ? 5 : y === 1944 ? 6 : 7);
const baseTier = (s) => {
  if (FIXED_TIER[s.id]) return FIXED_TIER[s.id];
  const t = yearTier(s.year) + (s.category === 'jet' || s.category === 'rocket' ? 1 : 0) + (prototypes.has(s.id) || s.variantClass === 'paper' ? 1 : 0);
  const planned = s.variantClass === 'paper' && s.year >= 1944 ? s.tier : 0;
  // A jet added by these tables always sits above the early American one.
  const late = made.has(s.id) && s.jetEngine?.spoolSec !== undefined ? 9 : 0;
  return Math.min(10, Math.max(t, planned, late));
};
for (const s of items) s.tier = baseTier(s);

const special = (s) => s.variantClass === 'unit' || s.variantClass === 'ace';
const free = (s) => s.unlockCost.supplyPoints === 0 && s.unlockCost.coreSalvage === 0;
const done = new Set();
const settle = (s) => {
  if (done.has(s.id)) return s;
  done.add(s.id);
  const first = s.prerequisiteStrikerIds[0];
  if (s.variantOf) {
    let pre = byId.get(first);
    const base = byId.get(s.variantOf);
    if (!pre || special(pre) || pre.year > s.year || (pre !== base && pre.variantOf !== base.id && !links.has(s.id))) pre = base;
    s.prerequisiteStrikerIds = [pre.id];
    s.tier = Math.max(s.tier, settle(pre).tier);
    return s;
  }
  if (first === undefined) return s;
  const fits = (p) => p && p !== s && !special(p) && p.year <= s.year && settle(p).tier < s.tier;
  // Walk back up the line until something older and lower turns up.
  let pre = byId.get(first);
  for (const seen = new Set(); pre && !fits(pre) && !seen.has(pre.id); pre = byId.get(pre.prerequisiteStrikerIds[0])) seen.add(pre.id);
  if (!fits(pre)) {
    const older = items
      .filter((p) => p.nationality === s.nationality && !p.variantOf && p.year <= s.year && p.tier < s.tier && p !== s)
      .sort((a, b) => (b.category === s.category) - (a.category === s.category) || b.tier - a.tier || b.year - a.year);
    pre = older.find(fits);
  }
  s.prerequisiteStrikerIds = pre ? [pre.id] : [];
  return s;
};
items.forEach(settle);

for (const s of items) {
  if (free(s)) continue;
  const rocketry = s.category === 'jet' || s.category === 'rocket';
  const jet = rocketry || s.jetEngine?.spoolSec !== undefined;
  if (s.variantClass) {
    s.unlockCost = cost(s.tier, s.year, s.variantClass, jet && (made.has(s.id) || rocketry));
    continue;
  }
  const mul = (jet ? 1.4 : s.category === 'liaison' ? 0.5 : 1) * (s.id === 'j7w1_shinden' ? 1.5 : 1);
  const supplyPoints = Math.round((TIER_SUPPLY[s.tier] * mul + Math.max(0, s.year - 1935) * 60) / 50) * 50;
  s.unlockCost = { supplyPoints, coreSalvage: Math.round(supplyPoints / 450) };
}
byId.get('j7w1_shinden').requiresMissionId = 'mission_31';
// Built on the Shinden, so it cannot open before it.
byId.get('j7w1_shinden_kai').requiresMissionId = 'mission_31';
// Late tiers open with the chapters (docs/10 §13). A later mission set by the tables stays. The P-80 is left out:
// its own prerequisite is gated already.
const TIER_GATE = { 5: 'mission_08', 6: 'mission_13', 7: 'mission_18', 8: 'mission_18' };
const missionNumber = (id) => (id ? Number(id.slice('mission_'.length)) : 0);
for (const s of items) {
  const gate = TIER_GATE[s.tier];
  if (gate && s.id !== 'p80_jet' && missionNumber(s.requiresMissionId) < missionNumber(gate)) s.requiresMissionId = gate;
}
// Scouts with a better search set than their base: id|lock multiplier|range m|contacts.
for (const [id, mul, range, count] of rows('radars')) {
  byId.get(id).radar = { lockRangeMul: +mul, senseRangeM: +range, senseCount: +count };
}

// ---- visuals: only units with a look of their own --------------------------------------------------
const TRIM = { unit: '#C9B458', ace: '#B5483A', paper: '#7C6FA8' };
const HULL = { fuso: '#C7CCB8', karlsland: '#8D96A3', britannia: '#A9967C', liberion: '#B8BDC2', romagna: '#9CAF88', orussia: '#A3A3A3', gallia: '#9DB4C0', suomus: '#D8DEE4' };
const visuals = json('data/visuals.json');
const kept = visuals.strikers.filter((l) => !l.assetId.startsWith('vis.striker.v_'));
const looks = new Map(kept.map((l) => [l.assetId, l]));
const previous = new Map(visuals.strikers.map((l) => [l.assetId, l]));
for (const s of items.filter((x) => x.visualId.startsWith('vis.striker.v_'))) {
  const base = s.variantOf ? looks.get(byId.get(s.variantOf).visualId) : null;
  const jet = s.jetEngine?.spoolSec !== undefined || (made.has(s.id) && (s.category === 'jet' || s.category === 'rocket'));
  const old = previous.get(s.visualId);
  looks.set(s.visualId, {
    ...(base ?? { hull: HULL[s.nationality], nose: 'sharp', girth: 1, lengthScale: 1, finScale: 1, extra: 'none', pushVanes: false }),
    assetId: s.visualId,
    tier: 4,
    trim: TRIM[s.variantClass] ?? base?.trim ?? '#5F7F9F',
    ...(jet ? { nose: 'intake', isJet: true, pushVanes: false } : {}),
    role: s.category,
    nation: s.nationality,
    mark: ['unit', 'ace', 'paper'].includes(s.variantClass) ? s.variantClass : undefined,
    // A look already on file keeps its own outline; a new one starts from its base.
    form: old ? old.form : base?.form,
  });
}
for (const s of items) { const l = looks.get(s.visualId); if (l) Object.assign(l, { role: s.category, nation: s.nationality }); }
const block = `"strikers": [\n${[...looks.values()].map((l) => `    ${JSON.stringify(l)}`).join(',\n')}\n  ]`;
write('data/visuals.json', read('data/visuals.json').replace(/"strikers": \[\n[\s\S]*?\n {2}\]/, () => block));

/** The repository's JSON style: two spaces, arrays of scalars on one line. */
const pretty = (v) =>
  JSON.stringify(v, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s*\]/g, (_, body) => `[${body.replace(/,\n\s+/g, ', ')}]`) + '\n';
write('data/strikers.json', pretty({ schemaVersion: 1, items: [...items, ...lent] }));
const assets = json('data/assets.json');
assets.items = [
  ...assets.items.filter((a) => !a.id.startsWith('vis.striker.v_')),
  ...[...looks.keys()].filter((id) => id.startsWith('vis.striker.v_')).map((id) => ({
    id, kind: 'mesh', placeholder: { primitive: 'cone', color: '#4a6a4a', sizeM: [0.3, 1, 0.3] }, source: null,
  })),
];
write('data/assets.json', pretty(assets));
console.log('total', items.length, 'added', made.size, 'own looks', looks.size - kept.length);

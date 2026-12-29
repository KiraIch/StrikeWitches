// Rebuilds the generated strikers from docs/research/aircraft_*.json (formulas: docs/03 §3.3).
// Usage: node tools/gen-strikers.mjs   (re-runnable; hand-tuned entries keep their numbers)
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const json = (p) => JSON.parse(read(p));
const write = (p, s) => writeFileSync(new URL(p, root), s);

/** Hand-tuned units of the earlier phases: only nationality-independent metadata is added to them. */
/** Formerly free hand-tuned starters: now researched like any other unit. Performance numbers unchanged. */
const RESEARCH_COST = { supplyPoints: 2000, coreSalvage: 2 };
const HAND = {
  a6m3a_zero22ko: { unlockCost: RESEARCH_COST }, a6m5_zero52: {}, n1k2j_shidenkai: {}, j7w1_shinden: {},
  bf109g2: {}, bf109g6: {}, bf109k4: {}, fw190d9: {}, spitfire_mk9: { unlockCost: RESEARCH_COST }, spitfire_mk22: {},
  fw190d6: { category: 'land_single', year: 1944 }, p51d: {}, p51h: {},
  g55_centauro: {}, g55s_strega: { category: 'land_single', year: 1944 },
  vg39: { category: 'land_single', year: 1940 }, vg39bis: { category: 'land_single', year: 1941 },
  mig60: { category: 'land_single', year: 1942 }, i225: { category: 'land_single', year: 1944 },
  p80_jet: {},
  // Lent by a side story only (loanOnly); kept as written.
  xj46_jackrabbit: { category: 'jet', year: 1945 },
  me262v1: { category: 'jet', year: 1941 },
};
/**
 * Performance on the same scale as the generated units, so research along a line never goes backwards
 * (docs/10 §11): speed, turn, thrust, payload, boost cost. Magic demand follows from them [設計假設].
 */
const PERF = {
  a6m3a_zero22ko: [63.5, 119, 2350, 18, 3.9], a6m5_zero52: [66, 116, 2400, 18, 4.2], a6m7_zero63: [67.5, 112, 2520, 24, 4.8],
  n1k2j_shidenkai: [74.6, 106, 2620, 24, 6.3],
  bf109g2: [72, 97, 2550, 18, 5.6], bf109g6: [72.5, 94, 2600, 26, 5.8], bf109k4: [79.7, 93, 2850, 24, 7],
  fw190d9: [77.6, 98, 2900, 34, 6.6], fw190d6: [76, 93, 2600, 30, 6],
  spitfire_mk9: [74, 108, 2550, 18, 5.5], spitfire_mk22: [81, 102, 2950, 26, 7.2],
  g55_centauro: [73.2, 97, 2560, 20, 5.6], g55s_strega: [74.5, 98, 2650, 24, 6.3],
};
const retune = (s) => {
  if (!PERF[s.id]) return s;
  const [maxSpeedMps, turnRateDegPerSec, thrustN, refPayloadKg, boostMpPerSec] = PERF[s.id];
  const reqMpMax = Math.round(
    12 + (maxSpeedMps - 40) * 1.7 + (thrustN - 1500) * 0.022 + (turnRateDegPerSec - 90) * 0.25 + (refPayloadKg - 18) * 0.4,
  );
  return { ...s, maxSpeedMps, turnRateDegPerSec, thrustN, refPayloadKg, boostMpPerSec, reqMpMax, reqMpRegenPerSec: r1(reqMpMax * 0.046) };
};

const NATIONS = ['fuso', 'karlsland', 'britannia', 'liberion', 'romagna', 'orussia', 'gallia', 'suomus'];
/** Heavy multi-engine boats, transports and reconnaissance bombers are not flight units. */
const BULK = ['flying_boat', 'recon_sea', 'recon_land', 'liaison'];
const BULK_MTOW_KG = 12000;
/** Piston fighters with a rocket booster: filed as rockets, but powerHp is the piston's horsepower. */
const COMPOSITE = ['i250', 'su5'];
/** Pure rocket interceptors come from the tables of docs/10 (gen-variants), not from the research files. */
const REMOVED = ['me163', 'j8m_shusui', 'bi1'];

/**
 * Each nation's weakest fighter: free and the default of its witches [設計假設]. Suomus has no
 * tier 1 fighter, so its lowest one (tier 2) stands in.
 */
const STARTERS = ['ki10_type95', 'nimrod', 'he51', 'f2f', 's510', 'cr32', 'i16', 'fokker_d21'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

const research = NATIONS.flatMap((n) => json(`docs/research/aircraft_${n}.json`));
for (const a of research) if (COMPOSITE.includes(a.id)) a.category = 'jet';
// Ids shorter than the schema allows get a nation prefix.
for (const a of research) if (a.id.length < 3) a.id = `${a.nation}_${a.id}`;
for (const a of research) {
  const short = a.predecessorId;
  if (short && short.length < 3) a.predecessorId = `${a.nation}_${short}`;
}
const byId = new Map(research.map((a) => [a.id, a]));
const excluded = research.filter((a) => !(a.id in HAND) && BULK.includes(a.category) && a.maxTakeoffKg >= BULK_MTOW_KG);
const wanted = research.filter((a) => !(a.id in HAND) && !excluded.includes(a) && !REMOVED.includes(a.id));
const stray = wanted.filter((a) => a.category === 'rocket');
if (stray.length > 0) throw new Error(`rocket units left: ${stray.map((a) => a.id).join(' ')}`);

const yearTier = (a) => {
  const y = a.firstServiceYear;
  const t = y <= 1936 ? 1 : y <= 1938 ? 2 : y <= 1940 ? 3 : y <= 1942 ? 4 : y === 1943 ? 5 : y === 1944 ? 6 : 7;
  return Math.min(8, t + (a.prototype || a.category === 'jet' || a.category === 'rocket' ? 1 : 0));
};

// ---- performance -------------------------------------------------------------------------------
function stats(a) {
  const cat = a.category;
  const composite = COMPOSITE.includes(a.id);
  const thrustKind = !composite && (cat === 'jet' || cat === 'rocket' || a.powerHp == null);
  const twin = cat === 'land_twin' || cat === 'night' || cat === 'flying_boat';
  const carrier = cat === 'carrier';
  const water = cat === 'seaplane_fighter' || cat === 'recon_sea' || cat === 'flying_boat';

  const speed = r1(clamp(12 + 0.095 * a.maxSpeedKmh, 42, 108));
  // Missing turn time: heavier airframes (a stand-in for wing loading) turn slower.
  const turnSec = a.turnTimeSec ?? clamp(13 + a.emptyKg / 700 + (twin ? 4 : 0), 14, 34);
  const turn = Math.round(clamp(100 * (18 / turnSec) ** 0.6 * (carrier ? 1.05 : 1), 55, 135));
  // Missing climb: power to weight.
  const climb = a.climbMs ?? clamp(((a.powerHp ?? 1000) / a.maxTakeoffKg) * 30, 3, 25);
  let thrust = 1150 + 68 * Math.min(climb, 25);
  if (cat === 'land_single') thrust *= 1.04;
  // Some research entries of pure jets and rockets give the thrust (kgf) in powerHp.
  if (thrustKind) thrust = 2700 + (a.thrustKgf ?? a.powerHp ?? 900) * 0.6;
  thrust = Math.round(clamp(thrust, 1500, 4300) / 10) * 10;

  const mass = r1(clamp(19 + a.maxTakeoffKg / 450 + (water ? 1.5 : 0), 20, 44));
  const useful = Math.max(0, a.maxTakeoffKg - a.emptyKg);
  const stores = a.payloadKg ?? useful * 0.2;
  const payload = Math.round(clamp(9 + stores / 120 + useful / 250 + (cat === 'land_single' ? 2 : 0), 12, 50));

  // Range buys endurance: the same magic keeps a long-ranged unit boosting longer.
  const endurance = clamp((Math.max(a.rangeKm, 150) / 1200) ** 0.35, 0.65, 1.55);
  // A composite only burns its booster while boosting: jet-like, not a pure rocket.
  const hunger = composite || cat === 'jet' ? 1.5 : cat === 'rocket' ? 2.6 : 1;
  const boostMp = r1(clamp(((3.6 + 0.085 * Math.max(0, speed - 45)) * hunger) / endurance, 2.5, 20));
  const boostMul = composite || cat === 'jet' ? 1.35 : cat === 'rocket' ? 1.6 : speed >= 72 ? 1.22 : speed >= 60 ? 1.2 : 1.18;

  const reqMp = Math.round(
    clamp(12 + (speed - 40) * 1.7 + (thrust - 1500) * 0.022 + (turn - 90) * 0.25 + (payload - 18) * 0.4, 30, 170) *
      (a.nation === 'suomus' ? 0.95 : 1),
  );
  const out = {
    massKg: mass,
    thrustN: thrust,
    refPayloadKg: payload,
    maxSpeedMps: speed,
    turnRateDegPerSec: turn,
    boostSpeedMul: boostMul,
    boostMpPerSec: boostMp,
    reqMpMax: reqMp,
    reqMpRegenPerSec: r1(reqMp * 0.046),
  };
  return out;
}

/** Reliability 1-2 (and every jet or rocket) reuses the engine overheat and flame-out rules. */
function engine(a) {
  const rel = a.reliability;
  if (a.category === 'jet' || a.category === 'rocket') {
    const bad = 5 - rel;
    return {
      heatPerSec: 10 + 3 * bad, superAccelHeatPerSec: 18 + 4 * bad, coolPerSec: 12,
      overheatThreshold: 90 - 5 * bad, faultChancePerSec: r2(0.12 + 0.1 * bad),
      faultDurationSec: 3 + bad, faultSpeedMul: 0.5, superAccelBonusMul: 1.2,
    };
  }
  if (rel > 2) return undefined;
  const worst = rel <= 1;
  return {
    heatPerSec: worst ? 13 : 9, superAccelHeatPerSec: worst ? 24 : 18, coolPerSec: 14,
    overheatThreshold: worst ? 70 : 85, faultChancePerSec: worst ? 0.3 : 0.12,
    faultDurationSec: worst ? 6 : 4, faultSpeedMul: worst ? 0.65 : 0.75, superAccelBonusMul: 1,
  };
}

/** Passive search radar: a longer lock and a few always-reported contacts. */
const RADAR = {
  night: { lockRangeMul: 1.5, senseRangeM: 4500, senseCount: 4 },
  flying_boat: { lockRangeMul: 1.45, senseRangeM: 6000, senseCount: 4 },
  recon_sea: { lockRangeMul: 1.35, senseRangeM: 5000, senseCount: 3 },
  recon_carrier: { lockRangeMul: 1.35, senseRangeM: 4500, senseCount: 3 },
  recon_land: { lockRangeMul: 1.3, senseRangeM: 4000, senseCount: 3 },
  liaison: { lockRangeMul: 1.15, senseRangeM: 2500, senseCount: 2 },
  seaplane_fighter: { lockRangeMul: 1.1, senseRangeM: 2000, senseCount: 2 },
};

// ---- tree --------------------------------------------------------------------------------------
const TIER_SUPPLY = [0, 600, 1200, 2200, 3400, 4800, 6400, 8500, 11000];
const cost = (tier, a) => {
  const special = a.category === 'jet' || a.category === 'rocket' ? 1.4 : a.category === 'liaison' ? 0.5 : 1;
  const supplyPoints = Math.round((TIER_SUPPLY[tier] * special + Math.max(0, a.firstServiceYear - 1935) * 60) / 50) * 50;
  return { supplyPoints, coreSalvage: Math.round(supplyPoints / 450) };
};

const current = json('data/strikers.json').items.filter((s) => s.id in HAND);
const hand = current.map((s) => {
  const src = byId.get(s.id);
  const meta = HAND[s.id];
  return {
    ...s,
    category: meta.category ?? src?.category ?? (s.jetEngine ? 'jet' : 'land_single'),
    year: meta.year ?? src.firstServiceYear,
    ...(meta.unlockCost ? { unlockCost: { ...meta.unlockCost } } : {}),
    ...(s.nationality === 'suomus' ? { universalAffinity: true } : {}),
  };
});

const placed = new Map(hand.map((s) => [s.id, s]));
const made = [];
const queue = [...wanted].sort((a, b) => yearTier(a) - yearTier(b) || a.firstServiceYear - b.firstServiceYear);
const pending = new Set(queue.map((a) => a.id));

function place(a) {
  if (placed.has(a.id)) return;
  pending.delete(a.id);
  let pred = null;
  const data = a.predecessorId;
  if (data && pending.has(data)) place(byId.get(data));
  if (data && placed.get(data)?.nationality === a.nation && placed.get(data).tier < 8) pred = placed.get(data);
  // The tier follows the year alone; gen-variants relinks a prerequisite that is not below it.
  const tier = yearTier(a);
  if (!pred) {
    // No usable ancestor in the data: continue the line of the same nation and category.
    pred =
      [...placed.values()]
        .filter((s) => s.nationality === a.nation && s.category === a.category && s.tier <= tier && s.year <= a.firstServiceYear)
        .sort((x, y) => y.tier - x.tier || y.year - x.year)[0] ?? null;
  }
  const jet = engine(a);
  const radar = RADAR[a.category];
  const item = {
    id: a.id,
    displayName: a.nameZh.slice(0, 40),
    nationality: a.nation,
    category: a.category,
    year: a.firstServiceYear,
    tier,
    ...stats(a),
    prerequisiteStrikerIds: pred ? [pred.id] : [],
    requiresMissionId: null,
    unlockCost: STARTERS.includes(a.id) ? { supplyPoints: 0, coreSalvage: 0 } : cost(tier, a),
    visualId: `vis.striker.${a.id}`,
    ...(jet ? { jetEngine: jet } : {}),
    ...(radar ? { radar } : {}),
    ...(a.nation === 'suomus' ? { universalAffinity: true } : {}),
  };
  placed.set(a.id, item);
  made.push(item);
}
queue.forEach(place);

// ---- visuals -----------------------------------------------------------------------------------
const PAINT = {
  fuso: ['#C7CCB8', '#6E8F72', 'round', 1],
  karlsland: ['#8D96A3', '#D2B04C', 'sharp', 0.92],
  britannia: ['#A9967C', '#557A95', 'round', 0.96],
  liberion: ['#B8BDC2', '#C96F4A', 'blunt', 1.14],
  romagna: ['#9CAF88', '#E0C097', 'long', 1],
  orussia: ['#A3A3A3', '#7A9E9F', 'blunt', 1.1],
  gallia: ['#9DB4C0', '#F1C0B9', 'sharp', 0.84],
  suomus: ['#D8DEE4', '#4F6D9A', 'ring', 1],
};
// `form` is written in visuals.json by hand; a rebuilt look keeps it.
const forms = new Map(json('data/visuals.json').strikers.map((l) => [l.assetId, l.form]));
const look = (s) => {
  const form = forms.get(s.visualId);
  const [hull, trim, nose, girth] = PAINT[s.nationality];
  const jet = s.category === 'jet' || s.category === 'rocket';
  const heavy = ['land_twin', 'night', 'flying_boat'].includes(s.category);
  const water = ['seaplane_fighter', 'recon_sea', 'flying_boat'].includes(s.category);
  const scout = s.category.startsWith('recon') || s.category === 'liaison';
  return {
    assetId: s.visualId,
    tier: Math.min(4, s.tier),
    hull,
    trim,
    nose: jet ? 'intake' : nose,
    girth: r2(girth * (heavy ? 1.15 : 1)),
    lengthScale: heavy ? 1.1 : s.category === 'liaison' ? 0.9 : 1,
    finScale: scout || s.category === 'carrier' ? 1.15 : 1,
    extra: water ? 'floats' : heavy ? 'sidepods' : scout ? 'belly' : 'none',
    pushVanes: false,
    ...(jet ? { isJet: true } : {}),
    ...(form ? { form } : {}),
  };
};

/** The repository's JSON style: two spaces, arrays of scalars on one line. */
const pretty = (v) =>
  JSON.stringify(v, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s*\]/g, (_, body) => `[${body.replace(/,\n\s+/g, ', ')}]`) + '\n';

const items = [...hand, ...made].map(retune);
write('data/strikers.json', pretty({ schemaVersion: 1, items }));

const generated = new Set(made.map((s) => s.visualId));
const handVisuals = new Set(hand.map((s) => s.visualId));
const stale = (id) => id.startsWith('vis.striker.') && !handVisuals.has(id);

const assets = json('data/assets.json');
assets.items = [
  ...assets.items.filter((a) => !stale(a.id)),
  ...[...generated].map((id) => ({
    id,
    kind: 'mesh',
    placeholder: { primitive: 'cone', color: '#4a6a4a', sizeM: [0.3, 1, 0.3] },
    source: null,
  })),
];
write('data/assets.json', pretty(assets));

// visuals.json keeps one recipe per line, so only the striker block is replaced.
// The variant looks stay for gen-variants, which reads their `form` back.
const text = read('data/visuals.json');
const lines = [...json('data/visuals.json').strikers.filter((l) => !stale(l.assetId) || l.assetId.startsWith('vis.striker.v_')), ...made.map(look)];
const block = `"strikers": [\n${lines.map((l) => `    ${JSON.stringify(l)}`).join(',\n')}\n  ]`;
write('data/visuals.json', text.replace(/"strikers": \[\n[\s\S]*?\n {2}\]/, () => block));

// ---- report ------------------------------------------------------------------------------------
const count = (list, key) => list.reduce((m, x) => ((m[x[key]] = (m[x[key]] ?? 0) + 1), m), {});
const used = made.map((s) => byId.get(s.id));
console.log('total', items.length, 'generated', made.length, 'hand', hand.length);
console.log('by nation', count(items, 'nationality'));
console.log('by tier', count(items, 'tier'));
console.log('confidence (generated)', count(used, 'confidence'));
console.log('excluded', excluded.map((a) => `${a.nation}:${a.id}`).join(' '));
console.log('cost total', items.reduce((s, x) => s + x.unlockCost.supplyPoints, 0), items.reduce((s, x) => s + x.unlockCost.coreSalvage, 0));

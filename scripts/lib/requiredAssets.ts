/**
 * The list of 01 §1.7. It lives outside src/ because the asset ids embed data ids (V-15).
 */
import type { RequiredAssets } from '../../src/data/crossCheck';

export const REQUIRED_ASSETS: RequiredAssets = {
  mesh:
    'vis.character.miyafuji_yoshika vis.character.sakamoto_mio vis.character.lynette_bishop vis.striker.a6m3a_zero22ko vis.striker.a6m5_zero52 vis.striker.n1k2j_shidenkai vis.striker.j7w1_shinden vis.striker.bf109g2 vis.striker.bf109g6 vis.striker.bf109k4 vis.striker.fw190d9 vis.striker.spitfire_mk9 vis.striker.spitfire_mk22 vis.weapon.type99_2_2_kai vis.weapon.mg42 vis.weapon.mg151_20 vis.weapon.boys_at_rifle vis.weapon.lahti_l39 vis.weapon.fuso_gunto vis.weapon.reppumaru vis.enemy.neuroi_drone_s vis.enemy.neuroi_fighter_m vis.enemy.neuroi_bomber_l vis.enemy.neuroi_fortress_xl vis.enemy.neuroi_runner_s vis.enemy.neuroi_lancer_m vis.enemy.neuroi_bulwark_m vis.enemy.neuroi_rocket_m vis.enemy.neuroi_mimic_m vis.enemy.neuroi_frost_l vis.enemy.neuroi_splitter_l vis.enemy.neuroi_carrier_xl vis.ally.convoy_ship',
  beam:
    'vis.attack.beam_red',
  particle:
    'vis.attack.bolt_red vis.fx.core_glow vis.fx.shatter vis.fx.muzzle vis.fx.trail',
  magic_circle:
    'vis.fx.shield vis.fx.cast_circle',
  sprite:
    'vis.fx.core_mark',
  sound:
    'sfx.weapon.type99_2_2_kai sfx.weapon.mg42 sfx.weapon.mg151_20 sfx.weapon.boys_at_rifle sfx.weapon.lahti_l39 sfx.weapon.fuso_gunto sfx.weapon.reppumaru sfx.attack.beam sfx.attack.bolt sfx.fx.shield_raise sfx.fx.shield_hit sfx.fx.shield_break sfx.fx.core_destroyed sfx.fx.plate_break sfx.fx.overheat sfx.fx.exhausted ui.confirm ui.cancel',
  music:
    'bgm.mission_01 bgm.mission_02 bgm.mission_03 bgm.hangar',
};


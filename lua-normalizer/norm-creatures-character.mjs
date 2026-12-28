/**
 * Normalizer for CCB Lua Platform v1 creature, mutation, bionic, spell,
 * martial-art, effect/enchantment, character, anatomy, damage, and achievement
 * content records into CCB-GUIDE / CDDA-schema JSON objects.
 */

import {
  applyCommonInheritance,
  copyMappedFields,
  formatFilename,
  gramsToMass,
  isPlainObject,
  milligramsToMass,
  millijoulesToEnergy,
  mlToVolume,
  normText,
  turnsToDuration,
} from "./helpers.mjs";

function tx(val, opts) {
  if (val == null || val === "__lua_fn__") return undefined;
  if (isPlainObject(val) && isPlainObject(val.ctxt)) {
    const c =
      typeof val.ctxt.context === "string" ? val.ctxt.context : undefined;
    const copy = { ...val };
    if (c) copy.ctxt = c;
    else delete copy.ctxt;
    return normText(copy, opts);
  }
  return normText(val, opts);
}

function txNonEmpty(val, opts) {
  const res = tx(val, opts);
  if (res === undefined || res === "") return undefined;
  if (
    isPlainObject(res) &&
    (res.str === "" || res.str_sp === "") &&
    !res.str_pl &&
    !res.ctxt
  ) {
    return undefined;
  }
  return res;
}

function txPlainString(val) {
  const res = tx(val);
  if (res === undefined) return undefined;
  if (typeof res === "string") return res;
  if (isPlainObject(res)) return res.str ?? res.str_sp ?? "";
  return String(res);
}

function asPlainObj(val) {
  if (isPlainObject(val)) return val;
  if (Array.isArray(val) && val.length === 0) return {};
  return undefined;
}

function asStringArray(val) {
  if (typeof val === "string") return [val];
  if (Array.isArray(val)) return val.filter((x) => typeof x === "string");
  return undefined;
}

function pushUnique(arr, val) {
  if (typeof val === "string" && val.length > 0 && !arr.includes(val)) {
    arr.push(val);
  }
}

function deepClean(val) {
  if (val === undefined || val === "__lua_fn__") return undefined;
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    const out = [];
    for (const item of val) {
      const cleaned = deepClean(item);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (typeof val.__t === "string") {
    return tx(val);
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (v === undefined || v === "__lua_fn__") continue;
    const cleaned = deepClean(v);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

function finalizeRecord(rec, out) {
  out.__filename = formatFilename(rec);
  return deepClean(out);
}

function applyInheritance(opts, out) {
  applyCommonInheritance(opts, out);
  if (typeof out.abstract === "string" && out.id === out.abstract) {
    delete out.id;
  }
  return out;
}

function toPairs(val) {
  if (Array.isArray(val)) {
    return val
      .filter((x) => Array.isArray(x) && x.length >= 2)
      .map((x) => [x[0], x[1]]);
  }
  if (isPlainObject(val)) {
    return Object.entries(val);
  }
  return undefined;
}

function normWeightedChoices(entries) {
  if (!Array.isArray(entries)) return undefined;
  return entries.map((e) => {
    if (typeof e === "string" || Array.isArray(e)) return e;
    if (isPlainObject(e)) {
      const id = e.id ?? e.group ?? e.item ?? e.part;
      const w = e.weight ?? e.prob ?? e.probability ?? 100;
      return [id, w];
    }
    return e;
  });
}

function normDamageUnit(u) {
  if (!isPlainObject(u)) return undefined;
  const out = {
    damage_type: u.damage_type ?? u.type ?? "bash",
  };
  if (u.amount !== undefined) out.amount = u.amount;
  const pen = u.armor_penetration ?? u.penetration ?? u.arpen;
  if (pen !== undefined) out.armor_penetration = pen;
  const am =
    u.armor_multiplier ?? u.armor_penetration_multiplier ?? u.arpen_mult;
  if (am !== undefined) out.armor_multiplier = am;
  const dm = u.damage_multiplier ?? u.damage_mult;
  if (dm !== undefined) out.damage_multiplier = dm;
  const cam =
    u.constant_armor_multiplier ??
    u.unconditional_armor_penetration_multiplier ??
    u.unc_arpen_mult;
  if (cam !== undefined) out.constant_armor_multiplier = cam;
  const cdm =
    u.constant_damage_multiplier ??
    u.unconditional_damage_multiplier ??
    u.unc_damage_mult;
  if (cdm !== undefined) out.constant_damage_multiplier = cdm;
  if (Array.isArray(u.barrels)) {
    out.barrels = u.barrels.map((b) => ({
      barrel_length: b.barrel_length ?? b.length,
      amount: b.amount,
    }));
  }
  return out;
}

function normDamageInstance(dmg) {
  if (!dmg) return undefined;
  if (isPlainObject(dmg) && (dmg.type || dmg.damage_type)) {
    return normDamageUnit(dmg);
  }
  if (Array.isArray(dmg)) {
    return dmg.map(normDamageUnit).filter(Boolean);
  }
  return undefined;
}

/* ========================================================================== *
 * 1. MONSTERS & HARVEST                                                      *
 * ========================================================================== */

function normMonsterSpell(spell) {
  if (!isPlainObject(spell)) return undefined;
  const out = { id: spell.id ?? spell.spell };
  copyMappedFields(spell, out, {
    once_in: "once_in",
    trigger_once_in: "once_in",
    min_level: "min_level",
    level: "min_level",
    max_level: "max_level",
    hit_self: "hit_self",
    self: "hit_self",
  });
  const msg = tx(spell.message ?? spell.trigger_message);
  if (msg !== undefined) out.message = msg;
  const npcMsg = tx(spell.npc_message ?? spell.npc_trigger_message);
  if (npcMsg !== undefined) out.npc_message = npcMsg;
  return out;
}

function normMonsterEffectList(effects) {
  if (!Array.isArray(effects)) return undefined;
  return effects.map((eff) => {
    const out = { id: eff.id };
    copyMappedFields(eff, out, {
      permanent: "permanent",
      affect_hit_body_part: "affect_hit_bp",
      affect_hit_bp: "affect_hit_bp",
      chance: "chance",
      body_part: "bp",
      bp: "bp",
      duration: "duration",
      intensity: "intensity",
    });
    if (eff.message !== undefined) out.message = tx(eff.message);
    return out;
  });
}

function normMonsterGunAttack(gun, dst) {
  if (!isPlainObject(gun)) return;
  copyMappedFields(gun, dst, {
    weapon: "gun_type",
    gun_type: "gun_type",
    ammo: "ammo_type",
    ammo_type: "ammo_type",
    strength: "fake_str",
    dexterity: "fake_dex",
    intelligence: "fake_int",
    perception: "fake_per",
    max_ammo: "max_ammo",
    targeting_cost: "targeting_cost",
    targeting_timeout: "targeting_timeout",
    targeting_extension: "targeting_timeout_extend",
    targeting_volume: "targeting_volume",
    lock_player: "require_targeting_player",
    lock_npc: "require_targeting_npc",
    lock_monster: "require_targeting_monster",
    laser_lock: "laser_lock",
    target_moving_vehicles: "target_moving_vehicles",
    require_sunlight: "require_sunlight",
  });
  for (const [lk, jk] of [
    ["description", "description"],
    ["failure_message", "failure_msg"],
    ["empty_sound", "no_ammo_sound"],
    ["targeting_sound", "targeting_sound"],
  ]) {
    if (gun[lk] !== undefined) dst[jk] = tx(gun[lk]);
  }
  if (Array.isArray(gun.skills)) {
    dst.fake_skills = gun.skills.map((s) =>
      Array.isArray(s) ? s : [s.id, s.level],
    );
  }
  if (Array.isArray(gun.ranges)) {
    dst.ranges = gun.ranges.map((r) => {
      if (Array.isArray(r)) return r;
      return r.mode !== undefined
        ? [r.minimum, r.maximum, r.mode]
        : [r.minimum, r.maximum];
    });
  }
}

const INLINE_TYPED_ATTACK_KINDS = new Set([
  "leap",
  "melee",
  "bite",
  "gun",
  "spell",
]);

function normMonsterAttackFields(attack, isStandalone) {
  const out = {};
  if (isStandalone) {
    out.type = "monster_attack";
    if (attack.kind !== undefined) out.attack_type = attack.kind;
    if (attack.id !== undefined) out.id = attack.id;
  } else if (attack.kind !== undefined) {
    if (INLINE_TYPED_ATTACK_KINDS.has(attack.kind)) {
      out.type = attack.kind;
      if (attack.id !== undefined) out.id = attack.id;
    } else {
      out.type = "monster_attack";
      out.attack_type = attack.kind;
      if (attack.id !== undefined) out.id = attack.id;
    }
  } else if (attack.id !== undefined) {
    out.id = attack.id;
  }

  if (attack.gun) normMonsterGunAttack(attack.gun, out);

  copyMappedFields(attack, out, {
    form: "mon_id",
    keep_speed: "poly_keep_speed",
    keep_hp: "poly_keep_hp",
    keep_anger: "poly_keep_anger",
    move_cost: "move_cost",
    accuracy: "accuracy",
    range: "range",
    minimum_hit_size: "hitsize_min",
    maximum_hit_size: "hitsize_max",
    throw_strength: "throw_strength",
    infection_chance: "infection_chance",
    no_infection_chance: "no_infection_chance",
    cooldown: "cooldown",
    minimum_damage_multiplier: "min_mul",
    maximum_damage_multiplier: "max_mul",
    minimum_range: "min_range",
    maximum_range: "max_range",
    minimum_target_distance: "min_consider_range",
    maximum_target_distance: "max_consider_range",
    allow_no_target: "allow_no_target",
    prefer_leap: "prefer_leap",
    random_leap: "random_leap",
    ignore_destination_terrain: "ignore_dest_terrain",
    ignore_destination_danger: "ignore_dest_danger",
    no_adjacent: "no_adjacent",
    dodgeable: "dodgeable",
    uncanny_dodgeable: "uncanny_dodgeable",
    blockable: "blockable",
    effects_require_damage: "effects_require_dmg",
    effects_require_organic: "effects_require_organic",
    spread_damage: "spread_damage",
    attack_upper: "attack_upper",
    grab: "grab",
    grab_sequence: "grab_sequence",
    attack_count: "attack_amount",
  });

  if (Array.isArray(attack.body_part_types)) {
    out.body_part_types = normWeightedChoices(attack.body_part_types);
  }
  if (Array.isArray(attack.body_parts)) {
    out.body_parts = normWeightedChoices(attack.body_parts);
  }
  if (attack.damage !== undefined) {
    out.damage_max_instance = normDamageInstance(attack.damage);
  }
  if (attack.spell !== undefined) {
    out.spell_data = normMonsterSpell(attack.spell);
  }
  for (const [lk, jk] of [
    ["message", "message"],
    ["casting_message", "monster_message"],
    ["avatar_hit", "hit_dmg_u"],
    ["avatar_miss", "miss_msg_u"],
    ["avatar_no_damage", "no_dmg_msg_u"],
    ["npc_hit", "hit_dmg_npc"],
    ["npc_miss", "miss_msg_npc"],
    ["npc_no_damage", "no_dmg_msg_npc"],
    ["avatar_thrown", "throw_msg_u"],
    ["npc_thrown", "throw_msg_npc"],
  ]) {
    if (attack[lk] !== undefined) out[jk] = tx(attack[lk]);
  }
  for (const [lk, jk] of [
    ["effects", "effects"],
    ["self_effects", "self_effects"],
    ["self_effects_always", "self_effects_always"],
    ["self_effects_on_hit", "self_effects_onhit"],
    ["self_effects_on_damage", "self_effects_ondmg"],
  ]) {
    if (Array.isArray(attack[lk])) {
      out[jk] = normMonsterEffectList(attack[lk]);
    }
  }
  if (isPlainObject(attack.grab_settings)) {
    const gd = {};
    copyMappedFields(attack.grab_settings, gd, {
      strength: "grab_strength",
      pull_chance: "pull_chance",
      drag_distance: "drag_distance",
      drag_deviation: "drag_deviation",
      break_distance: "drag_grab_break_distance",
      move_cost_multiplier: "drag_movecost_mod",
      pull_weight_ratio: "pull_weight_ratio",
      exclusive: "exclusive_grab",
      respect_seatbelts: "respect_seatbelts",
      effect: "grab_effect",
    });
    out.grab_data = gd;
  }
  return out;
}

function normMonsterAttacksList(attacks) {
  if (!Array.isArray(attacks)) return undefined;
  return attacks.map((a) => {
    if (Array.isArray(a)) return a;
    if (isPlainObject(a) && typeof a.reference === "string") {
      return [a.reference, a.cooldown];
    }
    return normMonsterAttackFields(a, false);
  });
}

function normMonsterDropEntry(entry) {
  if (!isPlainObject(entry)) return entry;
  const out = {};
  copyMappedFields(entry, out, {
    item: "item",
    group: "group",
    probability: "prob",
    prob: "prob",
    count: "count",
    charges: "charges",
    damage: "damage",
  });
  return out;
}

function normInlineWeakpoints(wps) {
  if (!Array.isArray(wps)) return undefined;
  return wps.map((wp) => {
    const out = { id: wp.id };
    if (wp.name !== undefined) out.name = tx(wp.name);
    copyMappedFields(wp, out, {
      coverage: "coverage",
      good: "is_good",
      head: "is_head",
      armor_multiplier: "armor_mult",
      armor_penalty: "armor_penalty",
      damage_multiplier: "damage_mult",
      critical_multiplier: "crit_mult",
      attack_coverage: "coverage_mult",
      difficulty: "difficulty",
    });
    if (Array.isArray(wp.effects)) {
      out.effects = wp.effects.map((ef) => {
        const eo = {};
        copyMappedFields(ef, eo, {
          effect: "effect",
          chance: "chance",
          permanent: "permanent",
          duration: "duration",
          intensity: "intensity",
          damage_percent: "damage_required",
          death_chance: "instant_death_chance",
        });
        if (ef.message !== undefined) eo.message = tx(ef.message);
        return eo;
      });
    }
    return out;
  });
}

function applyMonsterTraits(src, dst) {
  copyMappedFields(src, dst, {
    flags: "flags",
    species: "species",
    categories: "categories",
    weakpoint_sets: "weakpoint_sets",
    anger_triggers: "anger_triggers",
    fear_triggers: "fear_triggers",
    placate_triggers: "placate_triggers",
  });
  if (Array.isArray(src.families)) {
    dst.families = src.families.map((f) => {
      if (typeof f === "string") return f;
      const fo = { proficiency: f.proficiency };
      copyMappedFields(f, fo, { id: "id", bonus: "bonus", penalty: "penalty" });
      return fo;
    });
  }
  if (isPlainObject(src.move_skills)) {
    const ms = {};
    copyMappedFields(src.move_skills, ms, {
      climb: "climb",
      swim: "swim",
      dig: "dig",
    });
    dst.move_skills = ms;
  }
}

function applyMonsterStatChanges(src, dst, includeMassVol = false) {
  copyMappedFields(src, dst, {
    speed: "speed",
    hp: "hp",
    morale: "morale",
    melee_dice: "melee_dice",
    melee_sides: "melee_dice_sides",
    melee_dice_sides: "melee_dice_sides",
    melee_skill: "melee_skill",
    dodge: "dodge",
    attack_cost: "attack_cost",
    vision_day: "vision_day",
    vision_night: "vision_night",
    aggression: "aggression",
    regenerates: "regenerates",
  });
  if (includeMassVol) {
    copyMappedFields(src, dst, {
      mass: "weight",
      weight: "weight",
      volume: "volume",
    });
  }
  if (isPlainObject(src.armor)) dst.armor = { ...src.armor };
  if (src.melee_damage !== undefined) {
    dst.melee_damage = normDamageInstance(src.melee_damage);
  }
}

function normStaticMonster(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "MONSTER" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) {
    out.name = tx(opts.name, { allowPlural: !out.abstract });
  }
  if (opts.description !== undefined) out.description = tx(opts.description);

  copyMappedFields(opts, out, {
    ascii_picture: "ascii_picture",
    default_faction: "default_faction",
    symbol: "symbol",
    looks_like: "looks_like",
    body_type: "bodytype",
    bodytype: "bodytype",
    color: "color",
    volume: "volume",
    mass: "weight",
    weight: "weight",
    phase: "phase",
    harvest: "harvest",
    dissect: "dissect",
    decay: "decay",
    speed_description: "speed_description",
    revert_item: "revert_to_itype",
    broken_item: "broken_itype",
    mech_weapon: "mech_weapon",
    mech_battery: "mech_battery",
    zombify_into: "zombify_into",
    fungalize_into: "fungalize_into",
    burn_into: "burn_into",
    difficulty_adjustment: "diff",
    diff: "diff",
    hp: "hp",
    speed: "speed",
    aggression: "aggression",
    morale: "morale",
    tracking_distance: "tracking_distance",
    attack_cost: "attack_cost",
    melee_skill: "melee_skill",
    melee_dice: "melee_dice",
    melee_sides: "melee_dice_sides",
    melee_dice_sides: "melee_dice_sides",
    melee_cut: "melee_cut",
    melee_armor_penetration: "melee_dice_ap",
    grab_strength: "grab_strength",
    dodge: "dodge",
    bleed_rate: "bleed_rate",
    vision_day: "vision_day",
    vision_night: "vision_night",
    regenerates: "regenerates",
    mech_strength_bonus: "mech_str_bonus",
    melee_training_cap: "melee_training_cap",
    absorb_ml_per_hp: "absorb_ml_per_hp",
    split_move_cost: "split_move_cost",
    absorb_move_cost_min: "absorb_move_cost_min",
    absorb_move_cost_max: "absorb_move_cost_max",
    mountable_weight_ratio: "mountable_weight_ratio",
    status_chance_multiplier: "status_chance_multiplier",
    luminance: "luminance",
    absorb_move_cost_per_ml: "absorb_move_cost_per_ml",
    regenerates_in_dark: "regenerates_in_dark",
    regenerates_morale: "regen_morale",
    aggressive_to_characters: "aggro_character",
    trap_avoids: "trap_avoids",
    absorb_materials: "absorb_material",
    ignored_absorb_materials: "no_absorb_material",
    scents_tracked: "scents_tracked",
    scents_ignored: "scents_ignored",
    chat_topics: "chat_topics",
    mating_seasons: "baby_flags",
  });

  applyMonsterTraits(opts, out);
  if (Array.isArray(opts.weakpoints)) {
    out.weakpoints = normInlineWeakpoints(opts.weakpoints);
  }
  if (Array.isArray(opts.materials)) {
    out.material = opts.materials
      .map((m) => (typeof m === "string" ? m : m?.id ?? m?.type))
      .filter(Boolean);
  } else if (opts.material !== undefined) {
    out.material = opts.material;
  }
  if (isPlainObject(opts.armor)) out.armor = { ...opts.armor };
  if (isPlainObject(opts.starting_ammo)) {
    out.starting_ammo = { ...opts.starting_ammo };
  }
  if (opts.melee_damage !== undefined) {
    out.melee_damage = normDamageInstance(opts.melee_damage);
  }
  if (isPlainObject(opts.defense)) {
    out.special_when_hit = [opts.defense.id, opts.defense.chance];
  }
  if (isPlainObject(opts.block)) {
    const b = {};
    copyMappedFields(opts.block, b, {
      chance: "chance",
      effectiveness: "effectiveness",
      count: "count",
      ranged: "ranged",
    });
    out.block = b;
  }
  if (isPlainObject(opts.pathing)) {
    const ps = {};
    copyMappedFields(opts.pathing, ps, {
      max_distance: "max_dist",
      max_length: "max_length",
      bash_strength: "bash_strength",
      open_doors: "allow_open_doors",
      climb_stairs: "allow_climb_stairs",
      avoid_traps: "avoid_traps",
      avoid_sharp: "avoid_sharp",
      avoid_dangerous_fields: "avoid_dangerous_fields",
    });
    out.path_settings = ps;
  }
  if (isPlainObject(opts.pet)) {
    const pf = {};
    if (opts.pet.food !== undefined) pf.food = opts.pet.food;
    if (opts.pet.feed_message !== undefined) {
      pf.feed = txPlainString(opts.pet.feed_message);
    }
    if (opts.pet.pet_message !== undefined) {
      pf.pet = txPlainString(opts.pet.pet_message);
    }
    out.petfood = pf;
  }
  if (isPlainObject(opts.mount_items)) {
    const mi = {};
    copyMappedFields(opts.mount_items, mi, {
      tied: "tied",
      tack: "tack",
      armor: "armor",
    });
    out.mount_items = mi;
  }
  if (Array.isArray(opts.shearing)) {
    out.shearing = opts.shearing.map((y) => {
      const yo = { result: y.item };
      if (y.amount !== undefined) yo.amount = y.amount;
      if (y.volume_ratio !== undefined) yo.ratio_volume = y.volume_ratio;
      return yo;
    });
  }
  if (Array.isArray(opts.attack_effects)) {
    out.attack_effs = normMonsterEffectList(opts.attack_effects);
  }
  if (Array.isArray(opts.emissions)) {
    out.emit_fields = opts.emissions.map((e) => ({
      emit_id: e.id,
      delay: typeof e.delay === "number" ? turnsToDuration(e.delay) : e.delay,
    }));
  }
  if (isPlainObject(opts.regeneration_modifiers)) {
    out.regeneration_modifiers = { ...opts.regeneration_modifiers };
  }

  if (opts.upgrade === false) {
    out.upgrades = false;
  } else if (isPlainObject(opts.upgrade)) {
    const up = {};
    copyMappedFields(opts.upgrade, up, {
      half_life: "half_life",
      grow_at_age: "age_grow",
      spawn_range: "spawn_range",
      monster: "into",
      monster_group: "into_group",
      multiple_spawns: "multiple_spawns",
      despawn_when_null: "despawn_when_null",
    });
    out.upgrades = up;
  }
  if (isPlainObject(opts.reproduction)) {
    const rep = {};
    copyMappedFields(opts.reproduction, rep, {
      count: "baby_count",
      interval: "baby_timer",
    });
    if (isPlainObject(opts.reproduction.offspring)) {
      const bt = {};
      copyMappedFields(opts.reproduction.offspring, bt, {
        monster: "baby_monster",
        monster_group: "baby_monster_group",
        egg: "baby_egg",
        egg_group: "baby_egg_group",
      });
      rep.baby_type = bt;
    }
    out.reproduction = rep;
  }
  const biosig = asPlainObj(opts.biosignature);
  if (biosig) {
    const bs = {};
    copyMappedFields(biosig, bs, {
      item: "biosig_item",
      interval: "biosig_timer",
    });
    out.biosignature = bs;
  }
  if (Array.isArray(opts.attacks)) {
    out.special_attacks = normMonsterAttacksList(opts.attacks);
  }
  if (Array.isArray(opts.revive_forms)) {
    out.revive_forms = opts.revive_forms.map((f) => {
      const fo = {};
      if (f.monster) fo.monster = f.monster;
      if (f.monster_group) fo.monster_group = f.monster_group;
      return fo;
    });
  }
  if (isPlainObject(opts.death)) {
    const d = opts.death;
    if (typeof d.drops === "string") {
      out.death_drops = d.drops;
    } else if (Array.isArray(d.drops) && d.drops.length === 0) {
      out.death_drops = {};
    } else if (isPlainObject(d.drops)) {
      if (Array.isArray(d.drops.entries)) {
        out.death_drops = d.drops.entries.map(normMonsterDropEntry);
      } else {
        const dd = {};
        if (d.drops.kind !== undefined) dd.subtype = d.drops.kind;
        if (Array.isArray(d.drops.items)) {
          dd.items = d.drops.items.map(normMonsterDropEntry);
        }
        if (Array.isArray(d.drops.groups)) {
          dd.groups = normWeightedChoices(d.drops.groups);
        }
        out.death_drops = dd;
      }
    }
    const outcome = asPlainObj(d.outcome);
    if (outcome) {
      const df = {};
      if (outcome.corpse !== undefined) df.corpse_type = outcome.corpse;
      if (outcome.message !== undefined) df.message = tx(outcome.message);
      if (outcome.spell !== undefined) {
        df.effect = normMonsterSpell(outcome.spell);
      }
      out.death_function = df;
    }
  }
  if (isPlainObject(opts.inheritance)) {
    const inh = opts.inheritance;
    if (isPlainObject(inh.add)) {
      const ext = {};
      applyMonsterTraits(inh.add, ext);
      if (Array.isArray(inh.add.weakpoints)) {
        ext.weakpoints = normInlineWeakpoints(inh.add.weakpoints);
      }
      if (Array.isArray(inh.add.attacks)) {
        ext.special_attacks = normMonsterAttacksList(inh.add.attacks);
      }
      if (isPlainObject(inh.add.armor)) ext.armor = { ...inh.add.armor };
      out.extend = ext;
    }
    if (isPlainObject(inh.remove)) {
      const del = {};
      applyMonsterTraits(inh.remove, del);
      if (Array.isArray(inh.remove.attacks)) {
        del.special_attacks = inh.remove.attacks;
      }
      if (Array.isArray(inh.remove.weakpoints)) {
        del.weakpoints = inh.remove.weakpoints.map((id) =>
          typeof id === "string" ? { id } : id,
        );
      }
      out.delete = del;
    }
    if (isPlainObject(inh.scale)) {
      const prop = {};
      applyMonsterStatChanges(inh.scale, prop, true);
      out.proportional = prop;
    }
    if (isPlainObject(inh.offset)) {
      const rel = {};
      applyMonsterStatChanges(inh.offset, rel, false);
      out.relative = rel;
    }
  }

  return finalizeRecord(rec, out);
}

function setCountedPlural(out, pluralStr) {
  if (!pluralStr) return;
  if (typeof out.name === "string") {
    out.name = { str: out.name, str_pl: pluralStr };
  } else if (isPlainObject(out.name)) {
    const sg = out.name.str ?? out.name.str_sp ?? "";
    delete out.name.str_sp;
    out.name.str = sg;
    out.name.str_pl = pluralStr;
  }
}

function normBuilderMonster(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "MONSTER" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name, { allowPlural: true });
  if (opts.plural_name !== undefined) {
    setCountedPlural(out, txPlainString(opts.plural_name));
  }
  if (opts.description !== undefined) out.description = tx(opts.description);

  copyMappedFields(opts, out, {
    symbol: "symbol",
    color: "color",
    looks_like: "looks_like",
    body_type: "bodytype",
    default_faction: "default_faction",
    harvest: "harvest",
    dissect: "dissect",
    decay: "decay",
    speed_description: "speed_description",
    death_drops: "death_drops",
    phase: "phase",
    difficulty_adjustment: "diff",
    hp: "hp",
    speed: "speed",
    aggression: "aggression",
    morale: "morale",
    tracking_distance: "tracking_distance",
    attack_cost: "attack_cost",
    grab_strength: "grab_strength",
    melee_skill: "melee_skill",
    melee_dice: "melee_dice",
    melee_sides: "melee_dice_sides",
    melee_armor_penetration: "melee_dice_ap",
    dodge: "dodge",
    vision_day: "vision_day",
    vision_night: "vision_night",
    regenerates: "regenerates",
    bleed_rate: "bleed_rate",
    status_chance_multiplier: "status_chance_multiplier",
    luminance: "luminance",
    regenerates_in_dark: "regenerates_in_dark",
    regenerates_morale: "regen_morale",
    aggressive_to_characters: "aggro_character",
  });

  if (opts.volume !== undefined) out.volume = opts.volume;
  else if (opts.volume_ml !== undefined) out.volume = mlToVolume(opts.volume_ml);

  if (opts.weight !== undefined) out.weight = opts.weight;
  else if (opts.weight_grams !== undefined) {
    out.weight = gramsToMass(opts.weight_grams);
  }

  if (isPlainObject(opts.defense)) {
    out.special_when_hit = [opts.defense.id, opts.defense.chance];
  }
  if (opts.death_corpse_type !== undefined || opts.death_message !== undefined) {
    const df = {};
    if (opts.death_corpse_type !== undefined) {
      df.corpse_type = opts.death_corpse_type;
    }
    if (opts.death_message !== undefined) {
      df.message = tx(opts.death_message);
    }
    out.death_function = df;
  }

  const materials = [];
  const species = [];
  const categories = [];
  const flags = [];
  const armor = {};
  const meleeDamage = [];
  const attacks = [];
  const wpSets = [];
  const families = [];
  const emitFields = [];
  const startingAmmo = {};
  const scentsTracked = [];
  const scentsIgnored = [];
  const regenMods = {};
  const angerTriggers = [];
  const fearTriggers = [];
  const placateTriggers = [];

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "name":
        out.name = tx(a1, { allowPlural: true });
        break;
      case "plural_name":
        setCountedPlural(out, txPlainString(a1));
        break;
      case "description":
        out.description = tx(a1);
        break;
      case "material":
        pushUnique(materials, a1);
        break;
      case "species":
        pushUnique(species, a1);
        break;
      case "category":
        pushUnique(categories, a1);
        break;
      case "flag":
        pushUnique(flags, a1);
        break;
      case "armor":
        if (typeof a1 === "string" && typeof a2 === "number") armor[a1] = a2;
        break;
      case "melee_damage": {
        const du = { damage_type: a1, amount: a2 };
        if (a3 !== undefined && a3 !== 0) du.armor_penetration = a3;
        meleeDamage.push(du);
        break;
      }
      case "attack": {
        const atk = { id: a1 };
        if (a2 !== undefined && a2 !== null) atk.cooldown = a2;
        attacks.push(atk);
        break;
      }
      case "weakpoint_set":
        pushUnique(wpSets, a1);
        break;
      case "weakpoint_family":
        if (isPlainObject(a2)) {
          const fo = { proficiency: a1 };
          copyMappedFields(a2, fo, {
            id: "id",
            bonus: "bonus",
            penalty: "penalty",
          });
          families.push(fo);
        } else {
          families.push(a1);
        }
        break;
      case "emission":
        emitFields.push({ emit_id: a1, delay: turnsToDuration(a2) });
        break;
      case "starting_ammo":
        startingAmmo[a1] = a2;
        break;
      case "track_scent":
        pushUnique(scentsTracked, a1);
        break;
      case "ignore_scent":
        pushUnique(scentsIgnored, a1);
        break;
      case "regeneration_modifier":
        regenMods[a1] = a2;
        break;
      case "anger_trigger":
        pushUnique(angerTriggers, a1);
        break;
      case "fear_trigger":
        pushUnique(fearTriggers, a1);
        break;
      case "placate_trigger":
        pushUnique(placateTriggers, a1);
        break;
      default:
        break;
    }
  }

  if (materials.length) out.material = materials;
  if (species.length) out.species = species;
  if (categories.length) out.categories = categories;
  if (flags.length) out.flags = flags;
  if (Object.keys(armor).length) out.armor = armor;
  if (meleeDamage.length) out.melee_damage = meleeDamage;
  if (attacks.length) out.special_attacks = attacks;
  if (wpSets.length) out.weakpoint_sets = wpSets;
  if (families.length) out.families = families;
  if (emitFields.length) out.emit_fields = emitFields;
  if (Object.keys(startingAmmo).length) out.starting_ammo = startingAmmo;
  if (scentsTracked.length) out.scents_tracked = scentsTracked;
  if (scentsIgnored.length) out.scents_ignored = scentsIgnored;
  if (Object.keys(regenMods).length) out.regeneration_modifiers = regenMods;
  if (angerTriggers.length) out.anger_triggers = angerTriggers;
  if (fearTriggers.length) out.fear_triggers = fearTriggers;
  if (placateTriggers.length) out.placate_triggers = placateTriggers;

  return finalizeRecord(rec, out);
}

function normMonsterGroup(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "monstergroup" };
  if (opts.id !== undefined) out.id = opts.id;
  else if (opts.name !== undefined) out.id = opts.name;
  if (opts.default_monster) out.default = opts.default_monster;
  else if (opts.default) out.default = opts.default;
  if (opts.is_animal !== undefined) out.is_animal = opts.is_animal;
  if (opts.is_safe !== undefined) out.is_safe = opts.is_safe;
  if (opts.load_mode === "replace") out.override = true;

  const monsters = [];
  for (const call of calls) {
    const [m, id, weight, cost, packMin, packMax, extra] = call;
    if (m !== "monster" && m !== "group") continue;
    const entry = m === "monster" ? { monster: id } : { group: id };
    if (typeof weight === "number") entry.weight = weight;
    if (typeof cost === "number" && cost !== 1) entry.cost_multiplier = cost;
    if (
      typeof packMin === "number" &&
      typeof packMax === "number" &&
      (packMin !== 1 || packMax !== 1)
    ) {
      entry.pack_size = [packMin, packMax];
    }
    if (isPlainObject(extra)) {
      if (typeof extra.starts === "number" || typeof extra.starts === "string") {
        entry.starts = turnsToDuration(extra.starts);
      }
      if (typeof extra.ends === "number" || typeof extra.ends === "string") {
        entry.ends = turnsToDuration(extra.ends);
      }
      if (typeof extra.event === "string") entry.event = extra.event;
      if (Array.isArray(extra.conditions) && extra.conditions.length) {
        entry.conditions = extra.conditions;
      }
      if (Array.isArray(extra.ammo) && extra.ammo.length) {
        entry.spawn_data = {
          ammo: extra.ammo.map((a) => ({
            ammo_id: a.id,
            qty:
              a.maximum !== undefined && a.maximum !== a.minimum
                ? [a.minimum, a.maximum]
                : a.minimum,
          })),
        };
      }
    }
    monsters.push(entry);
  }
  out.monsters = monsters;
  return finalizeRecord(rec, out);
}

function normMonsterAttack(rec) {
  const out = normMonsterAttackFields(rec.opts ?? {}, true);
  return finalizeRecord(rec, out);
}

function normMonsterFlag(rec) {
  const opts = rec.opts ?? {};
  return finalizeRecord(rec, {
    type: "monster_flag",
    id: opts.id,
  });
}

function applyMonsterFactionRelations(src, dst) {
  for (const kind of ["by_mood", "neutral", "friendly", "hate"]) {
    if (src[kind] !== undefined) dst[kind] = src[kind];
  }
}

function normMonsterFaction(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "MONSTER_FACTION",
    name: opts.id ?? opts.name ?? "",
  };
  if (opts.base !== undefined) out.base_faction = opts.base;
  if (opts.copy_from !== undefined) out["copy-from"] = opts.copy_from;
  applyMonsterFactionRelations(opts, out);
  for (const op of ["extend", "delete"]) {
    if (isPlainObject(opts[op])) {
      const sub = {};
      applyMonsterFactionRelations(opts[op], sub);
      out[op] = sub;
    }
  }
  return finalizeRecord(rec, out);
}

function normSpecies(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "SPECIES",
    id: opts.id,
  };
  if (opts.description !== undefined) out.description = tx(opts.description);
  if (opts.footsteps !== undefined) out.footsteps = tx(opts.footsteps);
  if (opts.bleeds !== undefined) out.bleeds = opts.bleeds;

  const flags = [];
  const anger = [];
  const fear = [];
  const placate = [];
  for (const [m, a1] of calls) {
    if (m === "description") out.description = tx(a1);
    else if (m === "footsteps") out.footsteps = tx(a1);
    else if (m === "flag") pushUnique(flags, a1);
    else if (m === "anger") pushUnique(anger, a1);
    else if (m === "fear") pushUnique(fear, a1);
    else if (m === "placate") pushUnique(placate, a1);
  }
  if (flags.length) out.flags = flags;
  if (anger.length) out.anger_triggers = anger;
  if (fear.length) out.fear_triggers = fear;
  if (placate.length) out.placate_triggers = placate;
  return finalizeRecord(rec, out);
}

function normHarvestDrop(entry) {
  const out = { drop: entry.output ?? entry.drop };
  copyMappedFields(entry, out, {
    category: "type",
    type: "type",
    mass_ratio: "mass_ratio",
    maximum: "max",
    max: "max",
    base_quantity: "base_num",
    base_num: "base_num",
    skill_quantity: "scale_num",
    scale_num: "scale_num",
    flags: "flags",
    faults: "faults",
  });
  return out;
}

function normHarvest(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "harvest" };
  applyInheritance(opts, out);
  copyMappedFields(opts, out, {
    leftovers: "leftovers",
    butchery_requirements: "butchery_requirements",
  });
  if (opts.message !== undefined) out.message = txPlainString(opts.message);
  if (Array.isArray(opts.drops)) {
    out.entries = opts.drops.map(normHarvestDrop);
  } else if (!out["copy-from"]) {
    out.entries = [];
  }
  for (const op of ["extend", "delete"]) {
    if (isPlainObject(opts[op]) && Array.isArray(opts[op].drops)) {
      out[op] = { entries: opts[op].drops.map(normHarvestDrop) };
    }
  }
  return finalizeRecord(rec, out);
}

function normHarvestDropType(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "harvest_drop_type",
    id: opts.id,
  };
  copyMappedFields(opts, out, {
    item_group: "group",
    dissect_only: "dissect_only",
    field_dress_success: "msg_fielddress_succ",
    field_dress_failure: "msg_fielddress_fail",
    butcher_success: "msg_butcher_succ",
    butcher_failure: "msg_butcher_fail",
    dissect_success: "msg_dissect_succ",
    dissect_failure: "msg_dissect_fail",
  });
  const skills = [];
  for (const [m, a1] of calls) {
    if (m === "skill") pushUnique(skills, a1);
  }
  if (skills.length) out.harvest_skills = skills;
  return finalizeRecord(rec, out);
}

/* ========================================================================== *
 * 2. MUTATIONS, BIONICS, SPELLS, MARTIAL ARTS & EFFECTS                      *
 * ========================================================================== */

function applyMutationLinks(src, dst) {
  copyMappedFields(src, dst, {
    categories: "category",
    category: "category",
    prerequisites: "prereqs",
    prereqs: "prereqs",
    secondary_prerequisites: "prereqs2",
    prereqs2: "prereqs2",
    threshold_requirements: "threshreq",
    threshreq: "threshreq",
    cancels: "cancels",
    replacements: "changes_to",
    changes_to: "changes_to",
    additions: "leads_to",
    leads_to: "leads_to",
    flags: "flags",
    active_flags: "active_flags",
    inactive_flags: "inactive_flags",
    types: "types",
  });
}

function normStaticMutation(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "mutation" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.description !== undefined) out.description = tx(opts.description);

  copyMappedFields(opts, out, {
    scent_type: "scent_type",
    points: "points",
    vitamin_cost: "vitamin_cost",
    visibility: "visibility",
    ugliness: "ugliness",
    cost: "cost",
    scent_intensity: "scent_intensity",
    starting_trait: "starting_trait",
    chargen_allow_npc: "chargen_allow_npc",
    random_start_allowed: "random_start_allowed",
    mixed_effect: "mixed_effect",
    active: "active",
    starts_active: "starts_active",
    destroys_gear: "destroys_gear",
    allow_soft_gear: "allow_soft_gear",
    consumes_calories: "kcal",
    consumes_water: "thirst",
    consumes_rest: "sleepiness",
    consumes_mana: "mana",
    consumes_stamina: "stamina",
    valid: "valid",
    purifiable: "purifiable",
    threshold: "threshold",
    strict_threshold_requirements: "strict_threshreq",
    profession: "profession",
    debug: "debug",
    player_display: "player_display",
    vanity: "vanity",
    dummy: "dummy",
    activation_setup_only: "activated_is_setup",
    initial_martial_arts: "initial_ma_styles",
    threshold_substitutes: "threshold_substitutes",
    ignored_by: "ignored_by",
    empathize_with: "empathize_with",
    no_empathize_with: "no_empathize_with",
    can_only_eat: "can_only_eat",
    can_only_heal_with: "can_only_heal_with",
    can_heal_with: "can_heal_with",
    allowed_categories: "allowed_category",
    enchantments: "enchantments",
    bionic_exclusions: "no_cbm_on_bp",
    restricts_gear: "restricts_gear",
    remove_rigid: "remove_rigid",
    allowed_item_flags: "allowed_items",
    integrated_armor: "integrated_armor",
    body_temperature: "bodytemp_modifiers",
    universal_bionic_slots: "universal_bionic_slots",
    cooldown: "time",
  });

  applyMutationLinks(opts, out);
  for (const [lk, jk] of [
    ["add", "extend"],
    ["remove", "delete"],
  ]) {
    if (isPlainObject(opts[lk])) {
      const sub = {};
      applyMutationLinks(opts[lk], sub);
      out[jk] = sub;
    }
  }

  for (const [lk, jk] of [
    ["monster_cameras", "moncams"],
    ["spells_learned", "spells_learned"],
    ["craft_skill_bonuses", "craft_skill_bonus"],
    ["body_light", "lumination"],
    ["species_anger", "anger_relations"],
    ["vitamin_intervals", "vitamin_rates"],
    ["encumbrance", "encumbrance_always"],
    ["covered_encumbrance", "encumbrance_covered"],
  ]) {
    if (opts[lk] !== undefined) {
      const pairs = toPairs(opts[lk]);
      if (pairs) out[jk] = pairs;
    }
  }

  if (isPlainObject(opts.vitamin_absorption)) {
    out.vitamins_absorb_multi = Object.entries(opts.vitamin_absorption).map(
      ([mat, entries]) => [mat, toPairs(entries) ?? []],
    );
  }
  if (isPlainObject(opts.social_modifiers)) {
    out.social_modifiers = { ...opts.social_modifiers };
  }
  if (isPlainObject(opts.personality)) {
    out.personality_score = { ...opts.personality };
  }
  if (isPlainObject(opts.provided_qualities)) {
    out.provided_qualities = { ...opts.provided_qualities };
  }
  if (isPlainObject(opts.encumbrance_multipliers)) {
    out.encumbrance_multiplier_always = { ...opts.encumbrance_multipliers };
  }
  if (isPlainObject(opts.bionic_slots)) {
    out.bionic_slot_bonuses = { ...opts.bionic_slots };
  }
  if (Array.isArray(opts.armor)) {
    out.armor = opts.armor.map((e) => {
      const ao = {};
      if (e.parts !== undefined) ao.parts = e.parts;
      if (e.part_types !== undefined) ao.part_types = e.part_types;
      if (isPlainObject(e.resistances)) Object.assign(ao, e.resistances);
      return ao;
    });
  }
  if (Array.isArray(opts.wet_protection)) {
    out.wet_protection = opts.wet_protection.map((e) => {
      const wo = { part: e.part };
      copyMappedFields(e, wo, {
        ignored: "ignored",
        neutral: "neutral",
        good: "good",
      });
      return wo;
    });
  }
  if (Array.isArray(opts.variants)) {
    out.variants = opts.variants.map((v) => {
      const vo = { id: v.id };
      if (v.name !== undefined) vo.name = tx(v.name);
      if (v.description !== undefined) vo.description = tx(v.description);
      if (v.weight !== undefined) vo.weight = v.weight;
      if (v.append_description !== undefined) {
        vo.append_desc = v.append_description;
      }
      return vo;
    });
  }
  if (isPlainObject(opts.appearance)) {
    out.override_look = {
      id: opts.appearance.id,
      tile_category: opts.appearance.tile_category,
    };
  }
  if (opts.activation_message !== undefined) {
    out.activation_msg = tx(opts.activation_message);
  }
  for (const field of ["spawn_item", "ranged_mutation"]) {
    if (isPlainObject(opts[field])) {
      const act = {};
      if (opts[field].item !== undefined) act.type = opts[field].item;
      if (opts[field].message !== undefined) {
        act.message = tx(opts[field].message);
      }
      out[field] = act;
    }
  }
  if (isPlainObject(opts.transform)) {
    const tr = {};
    copyMappedFields(opts.transform, tr, {
      target: "target",
      active: "active",
      safe: "safe",
      moves: "moves",
    });
    if (opts.transform.message !== undefined) {
      tr.msg_transform = tx(opts.transform.message);
    }
    out.transform = tr;
  }
  if (Array.isArray(opts.attacks)) {
    out.attacks = opts.attacks.map((a) => {
      const ao = {};
      if (a.player_message !== undefined) ao.attack_text_u = tx(a.player_message);
      if (a.npc_message !== undefined) ao.attack_text_npc = tx(a.npc_message);
      copyMappedFields(a, ao, {
        required_mutations: "required_mutations",
        blocker_mutations: "blocker_mutations",
        body_part: "body_part",
        chance: "chance",
        native_effect: "hardcoded_effect",
      });
      if (a.base_damage !== undefined) {
        ao.base_damage = normDamageInstance(a.base_damage);
      }
      if (a.strength_damage !== undefined) {
        ao.strength_damage = normDamageInstance(a.strength_damage);
      }
      return ao;
    });
  }
  if (Array.isArray(opts.comfort)) {
    out.comfort = opts.comfort.map((p) => {
      const po = {};
      copyMappedFields(p, po, {
        comfort: "comfort",
        any_condition: "conditions_any",
        add_human_comfort: "add_human_comfort",
        use_better_comfort: "use_better_comfort",
        add_sleep_aids: "add_sleep_aids",
      });
      if (Array.isArray(p.conditions)) {
        po.conditions = p.conditions.map((c) => {
          const co = { type: c.kind ?? c.type };
          copyMappedFields(c, co, {
            id: "id",
            flag: "flag",
            intensity: "intensity",
            invert: "invert",
            active: "active",
          });
          return co;
        });
      }
      for (const [lk, jk] of [
        ["try_message", "msg_try"],
        ["hint_message", "msg_hint"],
        ["sleep_message", "msg_sleep"],
      ]) {
        if (isPlainObject(p[lk])) {
          const mo = {};
          if (p[lk].text !== undefined) mo.text = tx(p[lk].text);
          if (p[lk].rating !== undefined) mo.rating = p[lk].rating;
          po[jk] = mo;
        }
      }
      return po;
    });
  }

  const isEdit =
    rec.op === "edit" || String(rec.kind ?? "").startsWith("edit_");
  if (!out["copy-from"] && !out.abstract && !isEdit) {
    if (out.name === undefined) out.name = "";
    if (out.description === undefined) out.description = "";
    if (out.points === undefined) out.points = 0;
  }

  return finalizeRecord(rec, out);
}

const MUTATION_REL_FIELDS = {
  threshold_substitute: "threshold_substitutes",
  ignored_by: "ignored_by",
  empathize_with: "empathize_with",
  no_empathize_with: "no_empathize_with",
  can_only_eat: "can_only_eat",
  can_only_heal_with: "can_only_heal_with",
  can_heal_with: "can_heal_with",
  allowed_category: "allowed_category",
  prereq: "prereqs",
  prereq2: "prereqs2",
  threshold_requirement: "threshreq",
  cancel: "cancels",
  replace_with: "changes_to",
  lead_to: "leads_to",
  flag: "flags",
  active_flag: "active_flags",
  inactive_flag: "inactive_flags",
  type: "types",
  enchantment: "enchantments",
  no_cbm_bodypart: "no_cbm_on_bp",
  category: "category",
  restricts_gear: "restricts_gear",
  remove_rigid: "remove_rigid",
  allowed_item_flag: "allowed_items",
  integrated_armor: "integrated_armor",
  martial_art: "initial_ma_styles",
};

const MUTATION_INT_PAIR_FIELDS = {
  vitamin_rate: "vitamin_rates",
  monster_camera: "moncams",
  spell: "spells_learned",
  craft_skill_bonus: "craft_skill_bonus",
  anger_relation: "anger_relations",
  encumbrance_always: "encumbrance_always",
  encumbrance_covered: "encumbrance_covered",
};

function normBuilderMutation(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "mutation" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.description !== undefined) out.description = tx(opts.description);

  copyMappedFields(opts, out, {
    points: "points",
    vitamin_cost: "vitamin_cost",
    visibility: "visibility",
    ugliness: "ugliness",
    activation_cost: "cost",
    cost: "cost",
    universal_bionic_slots: "universal_bionic_slots",
    starting_trait: "starting_trait",
    chargen_allow_npc: "chargen_allow_npc",
    random_start_allowed: "random_start_allowed",
    mixed_effect: "mixed_effect",
    active: "active",
    starts_active: "starts_active",
    destroys_gear: "destroys_gear",
    allow_soft_gear: "allow_soft_gear",
    consumes_kcal: "kcal",
    consumes_thirst: "thirst",
    consumes_sleepiness: "sleepiness",
    consumes_mana: "mana",
    consumes_stamina: "stamina",
    valid: "valid",
    purifiable: "purifiable",
    threshold: "threshold",
    strict_threshold_requirement: "strict_threshreq",
    profession: "profession",
    debug: "debug",
    player_display: "player_display",
    vanity: "vanity",
    dummy: "dummy",
    scent_type: "scent_type",
    scent_intensity: "scent_intensity",
  });

  if (opts.cooldown_turns) out.time = turnsToDuration(opts.cooldown_turns);
  if (opts.bodytemp_min || opts.bodytemp_max) {
    out.bodytemp_modifiers = [opts.bodytemp_min ?? 0, opts.bodytemp_max ?? 0];
  }
  if (opts.activation_message !== undefined) {
    out.activation_msg = tx(opts.activation_message);
  }
  if (typeof opts.spawn_item === "string" && opts.spawn_item) {
    const si = { type: opts.spawn_item };
    if (opts.spawn_item_message !== undefined) {
      si.message = tx(opts.spawn_item_message);
    }
    out.spawn_item = si;
  }
  if (typeof opts.ranged_mutation === "string" && opts.ranged_mutation) {
    const rm = { type: opts.ranged_mutation };
    if (opts.ranged_mutation_message !== undefined) {
      rm.message = tx(opts.ranged_mutation_message);
    }
    out.ranged_mutation = rm;
  }
  if (opts.override_look_id) {
    out.override_look = {
      id: opts.override_look_id,
      tile_category: opts.override_look_category ?? "",
    };
  }
  if (isPlainObject(opts.social_modifiers)) {
    out.social_modifiers = { ...opts.social_modifiers };
  }

  applyMutationLinks(opts, out);

  const relLists = {};
  const addRel = (jsonKey, id) => {
    if (!id) return;
    if (!relLists[jsonKey]) {
      const existing = asStringArray(out[jsonKey]) ?? [];
      relLists[jsonKey] = [...existing];
    }
    if (!relLists[jsonKey].includes(id)) relLists[jsonKey].push(id);
  };

  const pairLists = {};
  const addPair = (jsonKey, k, v) => {
    if (!pairLists[jsonKey]) pairLists[jsonKey] = [];
    pairLists[jsonKey].push([k, v]);
  };

  const qualities = {};
  const bionicSlots = {};
  const encMults = {};
  const vitAbsorb = {};
  const armorByPart = new Map();
  const wetProtection = [];
  const variants = [];
  const attacks = [];
  const triggers = [];
  const comfort = [];

  const handleTransform = (t) => {
    if (!isPlainObject(t)) return;
    const tr = {};
    copyMappedFields(t, tr, {
      target: "target",
      active: "active",
      safe: "safe",
      moves: "moves",
    });
    const msg = t.message ?? t.msg_transform;
    if (msg !== undefined) tr.msg_transform = tx(msg);
    out.transform = tr;
  };

  const handleVariant = (v) => {
    if (!isPlainObject(v)) return;
    const vo = { id: v.id };
    if (v.name !== undefined) vo.name = tx(v.name);
    if (v.description !== undefined) vo.description = tx(v.description);
    if (v.weight !== undefined) vo.weight = v.weight;
    const app = v.append_description ?? v.append_desc;
    if (app !== undefined) vo.append_desc = app;
    variants.push(vo);
  };

  const handleArmor = (bp, dt, amount) => {
    if (!bp || !dt) return;
    if (!armorByPart.has(bp)) armorByPart.set(bp, { parts: [bp] });
    armorByPart.get(bp)[dt] = amount;
  };

  const handleAttack = (a) => {
    if (!isPlainObject(a)) return;
    const ao = {};
    const pu = a.player_message ?? a.attack_text_u;
    if (pu !== undefined) ao.attack_text_u = tx(pu);
    const pn = a.npc_message ?? a.attack_text_npc;
    if (pn !== undefined) ao.attack_text_npc = tx(pn);
    const bp = a.bodypart ?? a.body_part;
    if (bp) ao.body_part = bp;
    if (a.chance !== undefined) ao.chance = a.chance;
    const hc = a.hardcoded ?? a.hardcoded_effect;
    if (hc !== undefined) ao.hardcoded_effect = hc;
    if (Array.isArray(a.required_mutations)) {
      ao.required_mutations = a.required_mutations;
    }
    if (Array.isArray(a.blocker_mutations)) {
      ao.blocker_mutations = a.blocker_mutations;
    }
    if (a.base_damage !== undefined) {
      ao.base_damage = normDamageInstance(a.base_damage);
    }
    if (a.strength_damage !== undefined) {
      ao.strength_damage = normDamageInstance(a.strength_damage);
    }
    attacks.push(ao);
  };

  const handleReflex = (r) => {
    const conds = Array.isArray(r)
      ? r
      : isPlainObject(r) && Array.isArray(r.conditions)
        ? r.conditions
        : [];
    if (!conds.length) return;
    triggers.push(
      conds.map((c) => {
        const co = {};
        const mon = c.message_on ?? c.msg_on;
        if (mon !== undefined) {
          co.msg_on = { text: tx(mon) };
          const rt = c.message_on_type ?? c.msg_on_type;
          if (rt && rt !== "neutral") co.msg_on.rating = rt;
        }
        const moff = c.message_off ?? c.msg_off;
        if (moff !== undefined) {
          co.msg_off = { text: tx(moff) };
          const rt = c.message_off_type ?? c.msg_off_type;
          if (rt && rt !== "neutral") co.msg_off.rating = rt;
        }
        return co;
      }),
    );
  };

  if (isPlainObject(opts.transform)) handleTransform(opts.transform);
  if (isPlainObject(opts.personality)) {
    out.personality_score = { ...opts.personality };
  }
  if (Array.isArray(opts.variants)) opts.variants.forEach(handleVariant);
  if (Array.isArray(opts.armor)) {
    for (const a of opts.armor) {
      handleArmor(a.bodypart ?? a.part, a.damage_type ?? a.type, a.amount ?? 0);
    }
  }
  if (Array.isArray(opts.attacks)) opts.attacks.forEach(handleAttack);
  if (Array.isArray(opts.reflex_triggers)) {
    opts.reflex_triggers.forEach(handleReflex);
  }
  if (Array.isArray(opts.wet_protection)) {
    for (const w of opts.wet_protection) {
      wetProtection.push({
        part: w.bodypart ?? w.part,
        ignored: w.ignored ?? 0,
        neutral: w.neutral ?? 0,
        good: w.good ?? 0,
      });
    }
  }

  for (const call of calls) {
    const [m, a1, a2, a3, a4] = call;
    switch (m) {
      case "name":
        out.name = tx(a1);
        break;
      case "description":
        out.description = tx(a1);
        break;
      case "activation_message":
        out.activation_msg = tx(a1);
        break;
      case "variant":
        handleVariant(a1);
        break;
      case "transform":
        handleTransform(a1);
        break;
      case "personality":
        if (isPlainObject(a1)) out.personality_score = { ...a1 };
        break;
      case "relationship": {
        const jk = MUTATION_REL_FIELDS[a1];
        if (jk) addRel(jk, a2);
        break;
      }
      case "integer_value":
        if (a1 === "universal_bionic_slots") {
          out.universal_bionic_slots = a2;
        } else if (a1 === "quality") {
          qualities[a2] = a3;
        } else if (a1 === "bionic_slot_bonus") {
          bionicSlots[a2] = a3;
        } else if (MUTATION_INT_PAIR_FIELDS[a1]) {
          addPair(MUTATION_INT_PAIR_FIELDS[a1], a2, a3);
        }
        break;
      case "decimal_value":
        if (a1 === "lumination") addPair("lumination", a2, a3);
        else if (a1 === "encumbrance_multiplier") encMults[a2] = a3;
        break;
      case "vitamin_absorption":
        if (!vitAbsorb[a1]) vitAbsorb[a1] = [];
        vitAbsorb[a1].push([a2, a3]);
        break;
      case "wet_protection":
        wetProtection.push({
          part: a1,
          ignored: a2,
          neutral: a3,
          good: a4,
        });
        break;
      case "armor":
        handleArmor(a1, a2, a3);
        break;
      case "attack":
        handleAttack(a1);
        break;
      case "reflex":
        handleReflex(a1);
        break;
      case "comfort":
        if (isPlainObject(a1)) comfort.push({ ...a1 });
        break;
      default:
        break;
    }
  }

  for (const [jk, list] of Object.entries(relLists)) {
    if (list.length) out[jk] = list;
  }
  for (const [jk, list] of Object.entries(pairLists)) {
    if (list.length) out[jk] = list;
  }
  if (Object.keys(qualities).length) out.provided_qualities = qualities;
  if (Object.keys(bionicSlots).length) out.bionic_slot_bonuses = bionicSlots;
  if (Object.keys(encMults).length) {
    out.encumbrance_multiplier_always = encMults;
  }
  if (Object.keys(vitAbsorb).length) {
    out.vitamins_absorb_multi = Object.entries(vitAbsorb);
  }
  if (armorByPart.size) out.armor = [...armorByPart.values()];
  if (wetProtection.length) out.wet_protection = wetProtection;
  if (variants.length) out.variants = variants;
  if (attacks.length) out.attacks = attacks;
  if (triggers.length) out.triggers = triggers;
  if (comfort.length) out.comfort = comfort;

  const isEdit =
    rec.op === "edit" || String(rec.kind ?? "").startsWith("edit_");
  if (!out["copy-from"] && !out.abstract && !isEdit) {
    if (out.name === undefined) out.name = "";
    if (out.description === undefined) out.description = "";
    if (out.points === undefined) out.points = 0;
  }

  return finalizeRecord(rec, out);
}

function normMutationCategory(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "mutation_category",
    id: opts.id,
    name: opts.name !== undefined ? tx(opts.name) : opts.id ?? "",
  };
  if (opts.description !== undefined) out.description = tx(opts.description);
  if (opts.mutagen_message !== undefined) {
    out.mutagen_message = tx(opts.mutagen_message);
  }
  copyMappedFields(opts, out, {
    threshold_mutation: "threshold_mut",
    memorial_message: "memorial_message",
    vitamin: "vitamin",
    threshold_minimum: "threshold_min",
    base_removal_chance: "base_removal_chance",
    base_removal_cost_multiplier: "base_removal_cost_mul",
    work_in_progress: "wip",
    skip_consistency_test: "skip_test",
  });
  for (const [m, a1] of calls) {
    if (m === "name") out.name = tx(a1);
    else if (m === "mutagen_message") out.mutagen_message = tx(a1);
  }
  return finalizeRecord(rec, out);
}

function normMutationType(rec) {
  const opts = rec.opts ?? {};
  return finalizeRecord(rec, {
    type: "mutation_type",
    id: opts.id,
  });
}

function normTraitGroupEntry(entry) {
  if (!isPlainObject(entry)) return entry;
  const out = {};
  copyMappedFields(entry, out, {
    trait: "trait",
    group: "group",
    variant: "variant",
    weight: "prob",
    prob: "prob",
  });
  if (Array.isArray(entry.collection)) {
    out.collection = entry.collection.map(normTraitGroupEntry);
  }
  if (Array.isArray(entry.distribution)) {
    out.distribution = entry.distribution.map(normTraitGroupEntry);
  }
  return out;
}

function normTraitGroup(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "trait_group",
    id: opts.id,
    subtype: opts.kind ?? opts.subtype ?? "collection",
    traits: Array.isArray(opts.entries)
      ? opts.entries.map(normTraitGroupEntry)
      : [],
  };
  return finalizeRecord(rec, out);
}

function normBionic(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "bionic",
    id: opts.id,
    name: opts.name !== undefined ? tx(opts.name, { allowPlural: true }) : "",
    description: opts.description !== undefined ? tx(opts.description) : "",
  };
  if (opts.cant_remove_reason !== undefined) {
    out.cant_remove_reason = tx(opts.cant_remove_reason);
  }
  if (opts.activation_energy_millijoules) {
    out.act_cost = millijoulesToEnergy(opts.activation_energy_millijoules);
  }
  if (opts.deactivation_energy_millijoules) {
    out.deact_cost = millijoulesToEnergy(opts.deactivation_energy_millijoules);
  }
  if (opts.over_time_energy_millijoules) {
    out.react_cost = millijoulesToEnergy(opts.over_time_energy_millijoules);
  }
  if (opts.trigger_energy_millijoules) {
    out.trigger_cost = millijoulesToEnergy(opts.trigger_energy_millijoules);
  }
  if (opts.capacity_energy_millijoules) {
    out.capacity = millijoulesToEnergy(opts.capacity_energy_millijoules);
  }
  if (opts.charge_time_turns) {
    out.time = turnsToDuration(opts.charge_time_turns);
  }

  copyMappedFields(opts, out, {
    power_gen_emission: "power_gen_emission",
    fake_weapon: "fake_weapon",
    upgraded_bionic: "upgraded_bionic",
    required_bionic: "required_bionic",
    installation_requirement: "installation_requirement",
    fuel_efficiency: "fuel_efficiency",
    passive_fuel_efficiency: "passive_fuel_efficiency",
    fuel_capacity: "fuel_capacity",
    coverage_power_gen_penalty: "coverage_power_gen_penalty",
    dupes_allowed: "dupes_allowed",
    activated_on_install: "activated_on_install",
    included: "included",
    activate_remove_cbm: "activate_remove_cbm",
    is_remote_fueled: "is_remote_fueled",
    exothermic_power_gen: "exothermic_power_gen",
    activated_close_ui: "activated_close_ui",
    deactivated_close_ui: "deactivated_close_ui",
  });

  if (isPlainObject(opts.social_modifiers)) {
    out.social_modifiers = { ...opts.social_modifiers };
  } else if (
    opts.social_lie ||
    opts.social_persuade ||
    opts.social_intimidate
  ) {
    const sm = {};
    if (opts.social_lie) sm.lie = opts.social_lie;
    if (opts.social_persuade) sm.persuade = opts.social_persuade;
    if (opts.social_intimidate) sm.intimidate = opts.social_intimidate;
    out.social_modifiers = sm;
  }

  if (isPlainObject(opts.activation_spell)) {
    out.spell_on_activation = normMonsterSpell(opts.activation_spell);
  }

  const fuelOptions = [...(opts.fuel_options ?? [])];
  const enchantments = [...(opts.enchantments ?? [])];
  const maStyles = [...(opts.martial_arts ?? [])];
  const proficiencies = [...(opts.proficiencies ?? [])];
  const passiveItems = [...(opts.passive_pseudo_items ?? [])];
  const toggledItems = [...(opts.toggled_pseudo_items ?? [])];
  const canceledMutations = [...(opts.canceled_mutations ?? [])];
  const includedBionics = [...(opts.included_bionics ?? [])];
  const autoDeactivates = [...(opts.auto_deactivated_bionics ?? [])];
  const flags = [...(opts.flags ?? [])];
  const activeFlags = [...(opts.active_flags ?? [])];
  const inactiveFlags = [...(opts.inactive_flags ?? [])];
  const weaponFlags = [...(opts.installable_weapon_flags ?? [])];
  const replacedBps = [...(opts.replaced_bodyparts ?? [])];
  const mutationConflicts = [...(opts.mutation_conflicts ?? [])];
  const giveMutOnRemoval = [...(opts.give_mutation_on_removal ?? [])];
  const availableUpgrades = [...(opts.available_upgrades ?? [])];

  const occupiedBps = (opts.occupied_bodyparts ?? []).map((e) =>
    Array.isArray(e) ? e : [e.bodypart, e.slots ?? 0],
  );
  const encumbrance = (opts.encumbrance ?? []).map((e) =>
    Array.isArray(e) ? e : [e.bodypart, e.amount ?? 0],
  );
  const envProtec = (opts.environment_protection ?? []).map((e) =>
    Array.isArray(e) ? e : [e.bodypart, e.amount ?? 0],
  );

  const protecByBp = new Map();
  const addProtec = (bp, dt, amt) => {
    if (!bp || !dt) return;
    if (!protecByBp.has(bp)) protecByBp.set(bp, {});
    protecByBp.get(bp)[dt] = amt;
  };
  for (const p of opts.protection ?? []) {
    addProtec(p.bodypart, p.damage_type ?? p.type, p.amount ?? 0);
  }

  const learnedSpells = {};
  for (const s of opts.learned_spells ?? []) {
    if (s.spell) learnedSpells[s.spell] = s.level ?? 0;
  }

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "activation_spell":
        if (isPlainObject(a1)) out.spell_on_activation = normMonsterSpell(a1);
        break;
      case "fuel":
        fuelOptions.push(a1);
        break;
      case "enchantment":
        enchantments.push(a1);
        break;
      case "martial_art":
        maStyles.push(a1);
        break;
      case "proficiency":
        proficiencies.push(a1);
        break;
      case "passive_item":
        passiveItems.push(a1);
        break;
      case "toggled_item":
        toggledItems.push(a1);
        break;
      case "cancel_mutation":
        canceledMutations.push(a1);
        break;
      case "include_bionic":
        includedBionics.push(a1);
        break;
      case "auto_deactivate":
        autoDeactivates.push(a1);
        break;
      case "flag":
        if (a2 === "active") activeFlags.push(a1);
        else if (a2 === "inactive") inactiveFlags.push(a1);
        else flags.push(a1);
        break;
      case "environment_protection":
        envProtec.push([a1, a2]);
        break;
      case "armor":
        addProtec(a1, a2, a3);
        break;
      case "occupies":
        occupiedBps.push([a1, a2]);
        break;
      case "encumbers":
        encumbrance.push([a1, a2]);
        break;
      case "installable_weapon_flag":
        weaponFlags.push(a1);
        break;
      case "replace_bodypart":
        replacedBps.push(a1);
        break;
      case "conflict_mutation":
        mutationConflicts.push(a1);
        break;
      case "give_mutation_when_removed":
        giveMutOnRemoval.push(a1);
        break;
      case "learn_spell":
        if (a1) learnedSpells[a1] = a2 ?? 0;
        break;
      case "available_upgrade":
        availableUpgrades.push(a1);
        break;
      default:
        break;
    }
  }

  if (fuelOptions.length) out.fuel_options = fuelOptions;
  if (enchantments.length) out.enchantments = enchantments;
  if (maStyles.length) out.known_ma_styles = maStyles;
  if (proficiencies.length) out.learned_proficiencies = proficiencies;
  if (passiveItems.length) out.passive_pseudo_items = passiveItems;
  if (toggledItems.length) out.toggled_pseudo_items = toggledItems;
  if (canceledMutations.length) out.canceled_mutations = canceledMutations;
  if (includedBionics.length) out.included_bionics = includedBionics;
  if (autoDeactivates.length) out.auto_deactivates = autoDeactivates;
  if (flags.length) out.flags = flags;
  if (activeFlags.length) out.active_flags = activeFlags;
  if (inactiveFlags.length) out.inactive_flags = inactiveFlags;
  if (weaponFlags.length) out.installable_weapon_flags = weaponFlags;
  if (replacedBps.length) out.replaced_bodyparts = replacedBps;
  if (mutationConflicts.length) out.mutation_conflicts = mutationConflicts;
  if (giveMutOnRemoval.length) out.give_mut_on_removal = giveMutOnRemoval;
  if (availableUpgrades.length) out.available_upgrades = availableUpgrades;
  if (occupiedBps.length) out.occupied_bodyparts = occupiedBps;
  if (encumbrance.length) out.encumbrance = encumbrance;
  if (envProtec.length) out.env_protec = envProtec;
  if (protecByBp.size) out.protec = [...protecByBp.entries()];
  if (Object.keys(learnedSpells).length) out.learned_spells = learnedSpells;

  return finalizeRecord(rec, out);
}

const SPELL_STAT_NAMES = [
  "field_chance",
  "min_field_intensity",
  "field_intensity_increment",
  "max_field_intensity",
  "field_intensity_variance",
  "min_accuracy",
  "accuracy_increment",
  "max_accuracy",
  "min_damage",
  "damage_increment",
  "max_damage",
  "min_range",
  "range_increment",
  "max_range",
  "min_aoe",
  "aoe_increment",
  "max_aoe",
  "min_dot",
  "dot_increment",
  "max_dot",
  "min_duration",
  "duration_increment",
  "max_duration",
  "min_pierce",
  "pierce_increment",
  "max_pierce",
  "min_bash_scaling",
  "bash_scaling_increment",
  "max_bash_scaling",
  "base_energy_cost",
  "final_energy_cost",
  "energy_increment",
  "difficulty",
  "multiple_projectiles",
  "max_level",
  "base_casting_time",
  "final_casting_time",
  "casting_time_increment",
];

function normSpell(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "SPELL" };
  applyInheritance(opts, out);

  for (const field of [
    "name",
    "description",
    "message",
    "sound_description",
    "caster_condition_fail_message",
    "target_condition_fail_message",
  ]) {
    if (opts[field] !== undefined) out[field] = tx(opts[field]);
  }

  copyMappedFields(opts, out, {
    skill: "skill",
    components: "components",
    sound_type: "sound_type",
    sound_id: "sound_id",
    sound_variant: "sound_variant",
    shape: "shape",
    effect: "effect",
    effect_data: "effect_str",
    effect_str: "effect_str",
    explosion_light: "explosion_light",
    field: "field_id",
    field_id: "field_id",
    spell_class: "spell_class",
    damage_type: "damage_type",
    magic_type: "magic_type",
    teachable: "teachable",
    sound_ambient: "sound_ambient",
    max_book_level: "max_book_level",
  });

  if (typeof opts.energy_source === "string") {
    out.energy_source = opts.energy_source;
  } else if (isPlainObject(opts.energy_source)) {
    const es = { type: opts.energy_source.source ?? opts.energy_source.type };
    copyMappedFields(opts.energy_source, es, {
      vitamin: "vitamin",
      color: "color",
    });
    out.energy_source = es;
  } else if (isPlainObject(opts.energy)) {
    const src = opts.energy.source ?? opts.energy.type;
    if (opts.energy.vitamin || opts.energy.color) {
      const es = { type: src };
      copyMappedFields(opts.energy, es, {
        vitamin: "vitamin",
        color: "color",
      });
      out.energy_source = es;
    } else if (src) {
      out.energy_source = src;
    }
  }

  for (const stat of SPELL_STAT_NAMES) {
    const v = opts[stat];
    if (v === undefined || v === null) continue;
    if (typeof v === "number") {
      out[stat] = v;
    } else if (isPlainObject(v)) {
      if (typeof v.fallback === "number") {
        out[stat] = v.fallback;
      } else {
        const min = v.minimum ?? v.min;
        const max = v.maximum ?? v.max;
        if (min !== undefined && max !== undefined && min !== max) {
          out[stat] = [min, max];
        } else if (min !== undefined) {
          out[stat] = min;
        }
      }
    }
  }

  const validTargets = [...(asStringArray(opts.valid_targets) ?? [])];
  const flags = [...(asStringArray(opts.flags) ?? [])];
  const targetedMonsters = [...(asStringArray(opts.targeted_monsters) ?? [])];
  const targetedSpecies = [...(asStringArray(opts.targeted_species) ?? [])];
  const ignoredSpecies = [...(asStringArray(opts.ignored_species) ?? [])];
  const affectedBps = [...(asStringArray(opts.affected_bodyparts) ?? [])];
  const extraSpells = [
    ...(opts.extra_spells ?? opts.additional_spells ?? []).map(normMonsterSpell),
  ];
  const learnSpells = {};
  for (const ls of opts.learned_spells ?? []) {
    if (ls.spell) learnSpells[ls.spell] = ls.level ?? 0;
  }

  if (Array.isArray(opts.extend_flags)) {
    out.extend = { flags: opts.extend_flags };
  }
  if (isPlainObject(opts.channel)) {
    const ch = {};
    copyMappedFields(opts.channel, ch, {
      turns: "max_channel_turns",
      max_channel_turns: "max_channel_turns",
      spell: "channel_spell",
      channel_spell: "channel_spell",
      end_spell: "channel_end_spell",
      channel_end_spell: "channel_end_spell",
      interrupt_spell: "channel_interrupt_spell",
      channel_interrupt_spell: "channel_interrupt_spell",
      uses_energy: "channel_uses_energy",
      channel_uses_energy: "channel_uses_energy",
    });
    out.channel_data = ch;
  }

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "target":
        pushUnique(validTargets, a1);
        break;
      case "flag":
        pushUnique(flags, a1);
        break;
      case "target_monster":
        pushUnique(targetedMonsters, a1);
        break;
      case "target_species":
        pushUnique(targetedSpecies, a1);
        break;
      case "ignore_species":
        pushUnique(ignoredSpecies, a1);
        break;
      case "bodypart":
        pushUnique(affectedBps, a1);
        break;
      case "extra_spell":
        if (isPlainObject(a1)) extraSpells.push(normMonsterSpell(a1));
        break;
      case "learn_spell":
        if (a1) learnSpells[a1] = a2 ?? 0;
        break;
      case "stat":
        if (typeof a1 === "string" && typeof a2 === "number") out[a1] = a2;
        break;
      case "stat_range":
        if (typeof a1 === "string") out[a1] = a2 === a3 ? a2 : [a2, a3];
        break;
      case "caster_when":
        if (a2 !== undefined) out.caster_condition_fail_message = tx(a2);
        break;
      case "target_when":
        if (a2 !== undefined) out.target_condition_fail_message = tx(a2);
        break;
      default:
        break;
    }
  }

  if (validTargets.length) out.valid_targets = validTargets;
  if (flags.length) out.flags = flags;
  if (targetedMonsters.length) out.targeted_monster_ids = targetedMonsters;
  if (targetedSpecies.length) out.targeted_monster_species = targetedSpecies;
  if (ignoredSpecies.length) out.ignored_monster_species = ignoredSpecies;
  if (affectedBps.length) out.affected_body_parts = affectedBps;
  if (extraSpells.length) out.extra_effects = extraSpells;
  if (Object.keys(learnSpells).length) out.learn_spells = learnSpells;

  if (!out["copy-from"] && !out.abstract) {
    if (out.name === undefined) out.name = "";
    if (out.description === undefined) out.description = "";
  }

  return finalizeRecord(rec, out);
}

function normBonusEntry(entry) {
  const bo = {
    stat: entry.stat,
    scale: entry.scale,
  };
  const dtype = entry.type ?? entry.damage_type;
  if (dtype !== undefined) bo.type = dtype;
  const scaling = entry["scaling-stat"] ?? entry.scaling_stat;
  if (scaling !== undefined) bo["scaling-stat"] = scaling;
  return bo;
}

function normMartialArtBuff(buff) {
  const out = {
    id: buff.id ?? "",
    name: buff.name !== undefined ? tx(buff.name) : buff.id ?? "",
  };
  if (buff.description !== undefined) out.description = tx(buff.description);
  copyMappedFields(buff, out, {
    buff_duration: "buff_duration",
    max_stacks: "max_stacks",
    bonus_dodges: "bonus_dodges",
    free_dodges: "free_dodges",
    bonus_blocks: "bonus_blocks",
    persists: "persists",
    quiet: "quiet",
    stealthy: "stealthy",
    throw_immune: "throw_immune",
    melee_bash_damage_cap_bonus: "melee_bash_damage_cap_bonus",
    unarmed_allowed: "unarmed_allowed",
    melee_allowed: "melee_allowed",
    unarmed_weapons_allowed: "unarmed_weapons_allowed",
    strictly_unarmed: "strictly_unarmed",
    wall_adjacent: "wall_adjacent",
    weapon_categories_allowed: "weapon_categories_allowed",
    flags: "flags",
    req_buffs: "req_buffs",
    required_buffs_all: "required_buffs_all",
    required_buffs_any: "required_buffs_any",
    forbidden_buffs_all: "forbidden_buffs_all",
    forbidden_buffs_any: "forbidden_buffs_any",
    req_flags: "req_flags",
    required_char_flags: "required_char_flags",
    required_char_flags_all: "required_char_flags_all",
    forbidden_char_flags: "forbidden_char_flags",
  });
  if (Array.isArray(buff.skill_requirements)) {
    out.skill_requirements = buff.skill_requirements.map((r) => ({
      name: r.name ?? r.id,
      level: r.level,
    }));
  }
  if (Array.isArray(buff.weapon_damage_requirements)) {
    out.weapon_damage_requirements = buff.weapon_damage_requirements.map(
      (r) => ({
        type: r.type,
        min: r.min ?? r.minimum,
      }),
    );
  }
  if (Array.isArray(buff.flat_bonuses)) {
    out.flat_bonuses = buff.flat_bonuses.map(normBonusEntry);
  }
  if (Array.isArray(buff.mult_bonuses)) {
    out.mult_bonuses = buff.mult_bonuses.map(normBonusEntry);
  }
  return out;
}

const MA_BUFF_LISTS = [
  "static_buffs",
  "onmove_buffs",
  "onpause_buffs",
  "onhit_buffs",
  "onattack_buffs",
  "ondodge_buffs",
  "onblock_buffs",
  "ongethit_buffs",
  "onmiss_buffs",
  "oncrit_buffs",
  "onkill_buffs",
];

function normMartialArt(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "martial_art" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.description !== undefined) out.description = tx(opts.description);
  if (Array.isArray(opts.initiate)) {
    out.initiate = opts.initiate.map((m) => tx(m));
  } else if (opts.initiate_avatar || opts.initiate_npc) {
    out.initiate = [
      tx(opts.initiate_avatar) ?? "",
      tx(opts.initiate_npc) ?? "",
    ];
  }

  const autolearn = Array.isArray(opts.autolearn)
    ? opts.autolearn.map((e) =>
        Array.isArray(e) ? e : [e.skill ?? e.id, e.level],
      )
    : [];

  copyMappedFields(opts, out, {
    primary_skill: "primary_skill",
    priority: "priority",
    learn_difficulty: "learn_difficulty",
    leg_block: "leg_block",
    arm_block: "arm_block",
    nonstandard_block: "nonstandard_block",
    teachable: "teachable",
    strictly_melee: "strictly_melee",
    strictly_unarmed: "strictly_unarmed",
    allow_all_weapons: "allow_all_weapons",
    allow_melee: "allow_melee",
    force_unarmed: "force_unarmed",
    prevent_weapon_blocking: "prevent_weapon_blocking",
    arm_block_with_bio_armor_arms: "arm_block_with_bio_armor_arms",
    leg_block_with_bio_armor_legs: "leg_block_with_bio_armor_legs",
  });

  const techniques = [...(opts.techniques ?? [])];
  const weapons = [...(opts.weapons ?? [])];
  const weaponCategories = [...(opts.weapon_category ?? [])];

  for (const bl of MA_BUFF_LISTS) {
    if (Array.isArray(opts[bl])) {
      out[bl] = opts[bl].map(normMartialArtBuff);
    }
  }
  for (const op of ["extend", "delete"]) {
    if (isPlainObject(opts[op])) {
      const sub = {};
      copyMappedFields(opts[op], sub, {
        weapons: "weapons",
        techniques: "techniques",
        weapon_category: "weapon_category",
      });
      out[op] = sub;
    }
  }

  for (const [m, a1, a2] of calls) {
    if (m === "autolearn") autolearn.push([a1, a2]);
    else if (m === "technique") pushUnique(techniques, a1);
    else if (m === "weapon") pushUnique(weapons, a1);
    else if (m === "weapon_category") pushUnique(weaponCategories, a1);
  }

  if (autolearn.length) out.autolearn = autolearn;
  if (techniques.length) out.techniques = techniques;
  if (weapons.length) out.weapons = weapons;
  if (weaponCategories.length) out.weapon_category = weaponCategories;

  if (!out["copy-from"] && !out.abstract) {
    if (out.name === undefined) out.name = "";
    if (out.description === undefined) out.description = "";
  }

  return finalizeRecord(rec, out);
}

function normTechnique(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "technique" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.description !== undefined) out.description = tx(opts.description);
  if (opts.condition_description !== undefined) {
    out.condition_desc = tx(opts.condition_description);
  }

  if (Array.isArray(opts.messages)) {
    out.messages = opts.messages.map((m) => txPlainString(m));
  } else if (
    opts.avatar_message !== undefined ||
    opts.npc_message !== undefined
  ) {
    const u = txPlainString(opts.avatar_message) ?? "";
    const n = txPlainString(opts.npc_message) ?? "";
    if (u || n) out.messages = [u, n];
  }

  if (opts.cooldown !== undefined) {
    out.cooldown = opts.cooldown;
  } else if (opts.cooldown_turns > 0) {
    out.cooldown = turnsToDuration(opts.cooldown_turns);
  } else if (opts.cooldown_seconds > 0) {
    out.cooldown = `${Math.ceil(opts.cooldown_seconds)} s`;
  }

  if (opts.grapple_cooldown !== undefined) {
    out.grapple_cooldown = opts.grapple_cooldown;
  } else if (opts.grapple_cooldown_turns > 0) {
    out.grapple_cooldown = turnsToDuration(opts.grapple_cooldown_turns);
  }

  copyMappedFields(opts, out, {
    aoe: "aoe",
    grapple_action: "grapple_action",
    crit_tec: "crit_tec",
    crit_ok: "crit_ok",
    downed_target: "downed_target",
    stunned_target: "stunned_target",
    human_target: "human_target",
    wall_adjacent: "wall_adjacent",
    reach_tec: "reach_tec",
    reach_ok: "reach_ok",
    manual_activation: "manual_activation",
    needs_ammo: "needs_ammo",
    defensive: "defensive",
    disarms: "disarms",
    take_weapon: "take_weapon",
    side_switch: "side_switch",
    dummy: "dummy",
    dodge_counter: "dodge_counter",
    block_counter: "block_counter",
    miss_recovery: "miss_recovery",
    grab_break: "grab_break",
    knockback_follow: "knockback_follow",
    powerful_knockback: "powerful_knockback",
    unarmed_allowed: "unarmed_allowed",
    melee_allowed: "melee_allowed",
    unarmed_weapons_allowed: "unarmed_weapons_allowed",
    strictly_unarmed: "strictly_unarmed",
    weighting: "weighting",
    repeat_min: "repeat_min",
    repeat_max: "repeat_max",
    down_dur: "down_dur",
    stun_dur: "stun_dur",
    knockback_dist: "knockback_dist",
    knockback_spread: "knockback_spread",
    grapple_power: "grapple_power",
    grapple_stamina: "grapple_stamina",
    req_buffs: "req_buffs",
    required_buffs_all: "required_buffs_all",
    required_buffs_any: "required_buffs_any",
    forbidden_buffs_all: "forbidden_buffs_all",
    forbidden_buffs_any: "forbidden_buffs_any",
    required_weapon_flags: "req_flags",
    req_flags: "req_flags",
    required_char_flags: "required_char_flags",
    required_char_flags_all: "required_char_flags_all",
    forbidden_char_flags: "forbidden_char_flags",
  });

  const attackVectors = [...(opts.attack_vectors ?? [])];
  const flags = [...(opts.flags ?? [])];
  const weaponCategories = [
    ...(opts.weapon_categories ?? opts.weapon_categories_allowed ?? []),
  ];
  const skillReqs = (opts.skills ?? opts.skill_requirements ?? []).map((r) => ({
    name: r.name ?? r.id,
    level: r.level,
  }));
  if (Array.isArray(opts.weapon_damage)) {
    out.weapon_damage_requirements = opts.weapon_damage.map((r) => ({
      type: r.type,
      min: r.min ?? r.minimum,
    }));
  }
  const flatBonuses = Array.isArray(opts.flat_bonuses)
    ? opts.flat_bonuses.map(normBonusEntry)
    : [];
  const multBonuses = Array.isArray(opts.mult_bonuses)
    ? opts.mult_bonuses.map(normBonusEntry)
    : [];

  if (Array.isArray(opts.effects)) {
    out.tech_effects = opts.effects.map((ef) => {
      const eo = { id: ef.id };
      copyMappedFields(ef, eo, {
        duration_turns: "duration",
        duration: "duration",
        chance: "chance",
        permanent: "permanent",
        on_damage: "on_damage",
        required_flag: "req_flag",
      });
      if (ef.message !== undefined) eo.message = tx(ef.message);
      return eo;
    });
  }

  for (const call of calls) {
    const [m, a1, a2] = call;
    switch (m) {
      case "weapon_category":
        pushUnique(weaponCategories, a1);
        break;
      case "damage_multiplier":
        multBonuses.push({ stat: "damage", type: a1, scale: a2 });
        break;
      case "move_cost_multiplier":
        if (typeof a1 === "number" && a1 !== 1) {
          multBonuses.push({ stat: "movecost", scale: a1 });
        }
        break;
      case "accuracy_bonus":
        if (typeof a1 === "number" && a1 !== 0) {
          flatBonuses.push({ stat: "hit", scale: a1 });
        }
        break;
      case "flag":
        pushUnique(flags, a1);
        break;
      case "attack_vector":
        pushUnique(attackVectors, a1);
        break;
      case "requires_skill":
        skillReqs.push({ name: a1, level: a2 });
        break;
      default:
        break;
    }
  }

  if (attackVectors.length) out.attack_vectors = attackVectors;
  if (flags.length) out.flags = flags;
  if (weaponCategories.length) out.weapon_categories_allowed = weaponCategories;
  if (skillReqs.length) out.skill_requirements = skillReqs;
  if (flatBonuses.length) out.flat_bonuses = flatBonuses;
  if (multBonuses.length) out.mult_bonuses = multBonuses;

  if (!out["copy-from"] && !out.abstract && out.name === undefined) {
    out.name = "";
  }

  return finalizeRecord(rec, out);
}

const EFFECT_STAT_MOD_KEYS = {
  strength: "str_mod",
  dexterity: "dex_mod",
  perception: "per_mod",
  intelligence: "int_mod",
  speed: "speed_mod",
  dodge: "dodge_mod",
  hit: "hit_mod",
  bash: "bash_mod",
  cut: "cut_mod",
  size: "size_mod",
  healing: "healing_rate",
  healing_head: "healing_head",
  healing_torso: "healing_torso",
};

const EFFECT_MOD_PREFIXES = {
  pain: "pain",
  cough: "cough",
  hurt: "hurt",
  health: "health",
  health_modifier: "h_mod",
  sleepiness: "sleepiness",
  painkiller: "pkill",
  radiation: "rad",
  vomiting: "vomit",
  stamina: "stamina",
  stimulant: "stim",
  perspiration: "perspiration",
  hunger: "hunger",
  thirst: "thirst",
  focus: "focus",
  sensitivity: "sensitive",
  blood_pressure: "blood_pressure",
  heart_rate: "heart_rate",
  respiratory_rate: "respiratory_rate",
  sleep: "sleep",
};

const EFFECT_MOD_ACTIONS = {
  amount: "amount",
  minimum: "min",
  maximum: "max",
  maximum_value: "max_val",
  minimum_value: "min_val",
  chance_numerator: "chance",
  chance_denominator: "chance_bot",
  tick: "tick",
};

function getEffectModKey(kind, action) {
  if (EFFECT_STAT_MOD_KEYS[kind]) return EFFECT_STAT_MOD_KEYS[kind];
  const prefix = EFFECT_MOD_PREFIXES[kind] ?? kind;
  const suffix = EFFECT_MOD_ACTIONS[action] ?? action;
  return `${prefix}_${suffix}`;
}

function normEffectType(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "effect_type",
    id: opts.id,
  };

  const names = [];
  const descs = [];
  const reducedDescs = [];
  if (opts.name !== undefined) names.push(tx(opts.name));
  if (opts.description !== undefined) descs.push(tx(opts.description));

  if (opts.speed_name !== undefined) out.speed_name = tx(opts.speed_name);
  if (opts.remove_message !== undefined) {
    out.remove_message = tx(opts.remove_message);
  }
  if (opts.apply_message !== undefined) {
    out.apply_message = tx(opts.apply_message);
  }
  if (opts.death_message !== undefined) out.death_msg = tx(opts.death_message);
  if (opts.blood_analysis_description !== undefined) {
    out.blood_analysis_description = tx(opts.blood_analysis_description);
  }

  copyMappedFields(opts, out, {
    rating: "rating",
    death_event: "death_event",
    harmful_cough: "harmful_cough",
    apply_memorial_log: "apply_memorial_log",
    remove_memorial_log: "remove_memorial_log",
    maximum_intensity: "max_intensity",
    maximum_effective_intensity: "max_effective_intensity",
    duration_add_percent: "dur_add_perc",
    intensity_add_value: "int_add_val",
    intensity_decay_step: "int_decay_step",
    intensity_decay_tick: "int_decay_tick",
    intensity_decay_removes: "int_decay_remove",
    main_parts_only: "main_parts_only",
    pain_sizing: "pain_sizing",
    hurt_sizing: "hurt_sizing",
    painkiller_addiction_reduces: "pkill_addict_reduces",
    show_in_info: "show_in_info",
    show_intensity: "show_intensity",
    part_descriptions: "part_descs",
  });

  if (opts.maximum_duration_turns !== undefined) {
    out.max_duration = turnsToDuration(opts.maximum_duration_turns);
  }
  if (opts.intensity_duration_turns !== undefined) {
    out.int_dur_factor = turnsToDuration(opts.intensity_duration_turns);
  }

  const applyMsgs = [];
  const decayMsgs = [];
  const missMsgs = [];
  const flags = [];
  const immuneFlags = [];
  const immuneBpFlags = [];
  const resistTraits = [];
  const resistEffects = [];
  const removesEffects = [];
  const blocksEffects = [];
  const enchantments = [];
  const killChances = [];
  const durScaling = [];
  const limbScoreMods = [];
  const vitamins = [];
  const baseMods = {};
  const scalingMods = {};

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "name":
        names.push(tx(a1));
        break;
      case "description":
        descs.push(tx(a1));
        break;
      case "reduced_description":
        reducedDescs.push(tx(a1));
        break;
      case "apply_message":
        applyMsgs.push([tx(a1), a2]);
        break;
      case "decay_message":
        decayMsgs.push([tx(a1), a2]);
        break;
      case "miss_message":
        missMsgs.push([tx(a1), a2]);
        break;
      case "flag":
        pushUnique(flags, a1);
        break;
      case "immune_character_flag":
        pushUnique(immuneFlags, a1);
        break;
      case "immune_bodypart_flag":
        pushUnique(immuneBpFlags, a1);
        break;
      case "resist_trait":
        pushUnique(resistTraits, a1);
        break;
      case "resist_effect":
      case "resist_optional_effect":
        pushUnique(resistEffects, a1);
        break;
      case "removes_effect":
      case "removes_optional_effect":
        pushUnique(removesEffects, a1);
        break;
      case "blocks_effect":
      case "blocks_optional_effect":
        pushUnique(blocksEffects, a1);
        break;
      case "enchantment":
        enchantments.push(a1);
        break;
      case "death_chance":
        if (isPlainObject(a1)) {
          killChances.push([a1.numerator, a1.denominator]);
        }
        break;
      case "monster_death_chance":
        killChances.push([a1, a2]);
        break;
      case "on_hit_effect_duration": {
        const ds = { effect_id: a1, modifier: a2 };
        if (a3) ds.same_bp = true;
        durScaling.push(ds);
        break;
      }
      case "limb_score":
        if (isPlainObject(a2)) {
          const ls = { limb_score: a1 };
          copyMappedFields(a2, ls, {
            multiplier: "mod",
            resisted_multiplier: "resisted_mod",
            per_intensity: "scaling",
            resisted_per_intensity: "resisted_scaling",
          });
          limbScoreMods.push(ls);
        }
        break;
      case "vitamin":
        if (isPlainObject(a2)) {
          const vo = { vitamin: a1 };
          if (Array.isArray(a2.rates)) {
            vo.rate = a2.rates.map((r) => [r.minimum, r.maximum]);
          }
          if (Array.isArray(a2.tick_turns)) {
            vo.tick = a2.tick_turns.map(turnsToDuration);
          }
          if (Array.isArray(a2.absorption)) vo.absorb_mult = a2.absorption;
          if (Array.isArray(a2.resisted_rates)) {
            vo.red_rate = a2.resisted_rates.map((r) => [r.minimum, r.maximum]);
          }
          if (Array.isArray(a2.resisted_tick_turns)) {
            vo.red_tick = a2.resisted_tick_turns.map(turnsToDuration);
          }
          if (Array.isArray(a2.resisted_absorption)) {
            vo.red_absorb_mult = a2.resisted_absorption;
          }
          vitamins.push(vo);
        }
        break;
      case "modifier":
        if (isPlainObject(a3)) {
          const key = getEffectModKey(a1, a2);
          if (a3.base !== undefined || a3.resisted_base !== undefined) {
            baseMods[key] =
              a3.resisted_base !== undefined
                ? [a3.base ?? 0, a3.resisted_base]
                : [a3.base ?? 0];
          }
          if (
            a3.per_intensity !== undefined ||
            a3.resisted_per_intensity !== undefined
          ) {
            scalingMods[key] =
              a3.resisted_per_intensity !== undefined
                ? [a3.per_intensity ?? 0, a3.resisted_per_intensity]
                : [a3.per_intensity ?? 0];
          }
        }
        break;
      default:
        break;
    }
  }

  if (names.length) out.name = names;
  if (descs.length) out.desc = descs;
  if (reducedDescs.length) out.reduced_desc = reducedDescs;
  if (applyMsgs.length) out.apply_message = applyMsgs;
  if (decayMsgs.length) out.decay_messages = decayMsgs;
  if (missMsgs.length) out.miss_messages = missMsgs;
  if (flags.length) out.flags = flags;
  if (immuneFlags.length) out.immune_flags = immuneFlags;
  if (immuneBpFlags.length) out.immune_bp_flags = immuneBpFlags;
  if (resistTraits.length) out.resist_traits = resistTraits;
  if (resistEffects.length) out.resist_effects = resistEffects;
  if (removesEffects.length) out.removes_effects = removesEffects;
  if (blocksEffects.length) out.blocks_effects = blocksEffects;
  if (enchantments.length) out.enchantments = enchantments;
  if (killChances.length) out.chance_kill = killChances;
  if (durScaling.length) out.effect_dur_scaling = durScaling;
  if (limbScoreMods.length) out.limb_score_mods = limbScoreMods;
  if (vitamins.length) out.vitamins = vitamins;
  if (Object.keys(baseMods).length) out.base_mods = baseMods;
  if (Object.keys(scalingMods).length) out.scaling_mods = scalingMods;

  return finalizeRecord(rec, out);
}

const ENCH_MOD_SPEC = {
  value: ["values", "value"],
  skill: ["skills", "value"],
  custom: ["custom", "value"],
  encumbrance: ["encumbrance_modifier", "part"],
  max_hp: ["max_hp_modifier", "part"],
  limb_score: ["limb_score_modifier", "score"],
  melee_damage: ["melee_damage_bonus", "type"],
  incoming_damage: ["incoming_damage_mod", "type"],
  post_armor_damage: ["incoming_damage_mod_post_absorbed", "type"],
};

function normEnchantment(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "enchantment",
    id: opts.id,
  };
  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.description !== undefined) out.description = tx(opts.description);
  copyMappedFields(opts, out, {
    has: "has",
    condition: "condition",
    emitter: "emitter",
  });

  const modLists = {};
  const addMod = (kind, target, mopts) => {
    const spec = ENCH_MOD_SPEC[kind];
    if (!spec || !target || !isPlainObject(mopts)) return;
    const [jsonArrayKey, targetKey] = spec;
    const entry = { [targetKey]: target };
    if (mopts.part) entry.part = mopts.part;
    if (mopts.add !== undefined) entry.add = mopts.add;
    if (mopts.multiply !== undefined) entry.multiply = mopts.multiply;
    if (!modLists[jsonArrayKey]) modLists[jsonArrayKey] = [];
    modLists[jsonArrayKey].push(entry);
  };

  for (const [kind, [jsonKey, targetKey]] of Object.entries(ENCH_MOD_SPEC)) {
    for (const item of opts[jsonKey] ?? []) {
      addMod(kind, item?.[targetKey], item);
    }
  }

  const enchEffects = (opts.ench_effects ?? []).map((e) => ({
    effect: e.effect,
    intensity: e.intensity ?? 1,
  }));
  const modBodyparts = [];
  const addBpChange = (gain, lose) => {
    const ch = {};
    if (gain) ch.gain = gain;
    if (lose) ch.lose = lose;
    if (ch.gain || ch.lose) modBodyparts.push(ch);
  };
  for (const b of opts.modified_bodyparts ?? []) {
    addBpChange(b.gain, b.lose);
  }
  const mutations = [...(opts.mutations ?? [])];
  const hitYou = (opts.hit_you_effect ?? []).map(normMonsterSpell);
  const hitMe = (opts.hit_me_effect ?? []).map(normMonsterSpell);
  const intermittent = [];
  for (const ie of opts.intermittent_effects ?? []) {
    if (isPlainObject(ie.spell)) {
      intermittent.push({
        frequency: turnsToDuration(ie.frequency_turns ?? 0),
        spell_effects: [normMonsterSpell(ie.spell)],
      });
    }
  }
  const visions = [];
  const addVision = (v) => {
    if (!isPlainObject(v)) return;
    const vo = {};
    copyMappedFields(v, vo, {
      distance: "distance",
      precise: "precise",
      ignores_aiming_cone: "ignores_aiming_cone",
    });
    if (Array.isArray(v.descriptions)) {
      vo.descriptions = v.descriptions.map((d) => {
        const dso = {};
        copyMappedFields(d, dso, {
          id: "id",
          color: "color",
          symbol: "symbol",
          sym: "symbol",
        });
        if (d.text !== undefined) dso.text = tx(d.text);
        return dso;
      });
    }
    visions.push(vo);
  };
  for (const v of opts.special_vision ?? []) addVision(v);

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    if (m === "modifier") addMod(a1, a2, a3);
    else if (ENCH_MOD_SPEC[m]) addMod(m, a1, a2);
    else if (m === "effect") enchEffects.push({ effect: a1, intensity: a2 });
    else if (m === "bodypart_change") addBpChange(a1, a2);
    else if (m === "mutation") pushUnique(mutations, a1);
    else if (m === "hit_you") hitYou.push(normMonsterSpell(a1));
    else if (m === "hit_me") hitMe.push(normMonsterSpell(a1));
    else if (m === "every" && isPlainObject(a2)) {
      intermittent.push({
        frequency: turnsToDuration(a1),
        spell_effects: [normMonsterSpell(a2)],
      });
    } else if (m === "vision") addVision(a1);
  }

  for (const [jk, list] of Object.entries(modLists)) {
    if (list.length) out[jk] = list;
  }
  if (enchEffects.length) out.ench_effects = enchEffects;
  if (modBodyparts.length) out.modified_bodyparts = modBodyparts;
  if (mutations.length) out.mutations = mutations;
  if (hitYou.length) out.hit_you_effect = hitYou;
  if (hitMe.length) out.hit_me_effect = hitMe;
  if (intermittent.length) {
    out.intermittent_activation = { effects: intermittent };
  }
  if (visions.length) out.special_vision = visions;

  return finalizeRecord(rec, out);
}

/* ========================================================================== *
 * 3. CHARACTER, STATS, BODY PARTS & ACHIEVEMENTS                             *
 * ========================================================================== */

function normProficiency(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "proficiency",
    id: opts.id,
    name: opts.name !== undefined ? tx(opts.name) : opts.id ?? "",
    description: opts.description !== undefined ? tx(opts.description) : "",
    category: opts.category ?? "",
    can_learn: opts.can_learn ?? true,
  };
  copyMappedFields(opts, out, {
    time_to_learn: "time_to_learn",
    ignore_focus: "ignore_focus",
    teachable: "teachable",
    time_multiplier: "default_time_multiplier",
    skill_penalty: "default_skill_penalty",
    weakpoint_bonus: "default_weakpoint_bonus",
    weakpoint_penalty: "default_weakpoint_penalty",
    requires: "required_proficiencies",
  });
  if (isPlainObject(opts.bonuses)) {
    const bonuses = {};
    for (const [cat, vals] of Object.entries(opts.bonuses)) {
      if (Array.isArray(vals)) {
        bonuses[cat] = vals.map((b) => ({
          type: b.attribute ?? b.type,
          value: b.value,
        }));
      }
    }
    out.bonuses = bonuses;
  }
  return finalizeRecord(rec, out);
}

function normProficiencyCategory(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "proficiency_category",
    id: opts.id,
    name: opts.name !== undefined ? tx(opts.name) : opts.id ?? "",
  };
  if (opts.description !== undefined) out.description = tx(opts.description);
  return finalizeRecord(rec, out);
}

function normSkill(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "skill",
    id: opts.id,
    name:
      opts.name !== undefined
        ? tx(opts.name, { allowPlural: true })
        : opts.id ?? "",
    description: opts.description !== undefined ? tx(opts.description) : "",
  };
  copyMappedFields(opts, out, {
    display_category: "display_category",
    sort_rank: "sort_rank",
    teachable: "teachable",
    obsolete: "obsolete",
    consumes_focus: "consumes_focus",
  });

  const tags = [];
  const companionPractice = [];
  const theoryMap = new Map();
  const practiceMap = new Map();
  const reqAllTraits = [];
  const reqAnyTraits = [];

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "tag":
        pushUnique(tags, a1);
        break;
      case "companion_practice":
        companionPractice.push({ skill: a1, weight: a2 });
        break;
      case "level_description":
        theoryMap.set(a1, tx(a2));
        if (a3 !== undefined && a3 !== null) practiceMap.set(a1, tx(a3));
        break;
      case "level_description_practice":
        practiceMap.set(a1, tx(a2));
        break;
      case "requires_all_trait":
        pushUnique(reqAllTraits, a1);
        break;
      case "requires_any_trait":
        pushUnique(reqAnyTraits, a1);
        break;
      case "attack_time":
        out.time_to_attack = {
          min_time: a1,
          base_time: a2,
          time_reduction_per_level: a3,
        };
        break;
      case "companion_rank_factors":
        if (a1) out.companion_combat_rank_factor = a1;
        if (a2) out.companion_survival_rank_factor = a2;
        if (a3) out.companion_industry_rank_factor = a3;
        break;
      default:
        break;
    }
  }

  if (tags.length) out.tags = tags;
  if (companionPractice.length) {
    out.companion_skill_practice = companionPractice;
  }
  if (theoryMap.size) {
    out.level_descriptions_theory = [...theoryMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([level, description]) => ({ level, description }));
  }
  if (practiceMap.size) {
    out.level_descriptions_practice = [...practiceMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([level, description]) => ({ level, description }));
  }
  if (reqAllTraits.length) out.requires_all_traits = reqAllTraits;
  if (reqAnyTraits.length) out.requires_any_traits = reqAnyTraits;

  return finalizeRecord(rec, out);
}

function normBodyPart(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const id = opts.id ?? "";
  const name = tx(opts.name) ?? "";
  const nameMultiple = txNonEmpty(opts.plural_name);
  const accusative = txNonEmpty(opts.accusative) ?? name;
  const accusativeMultiple = txNonEmpty(opts.plural_accusative);
  const heading = txNonEmpty(opts.heading) ?? name;
  const headingMultiple =
    txNonEmpty(opts.plural_heading) ?? nameMultiple ?? heading;
  const encumbranceText = tx(opts.encumbrance_text) ?? "";
  const hpBarText = txNonEmpty(opts.hp_bar_text);

  const mainPart = opts.main_part || id;
  const connectedTo = opts.connected_to || mainPart;
  const oppositePart = opts.opposite || id;

  const out = {
    type: "body_part",
    id,
    name,
    accusative,
    heading,
    heading_multiple: headingMultiple,
    encumbrance_text: encumbranceText,
    hit_size: opts.hit_size ?? 1,
    hit_difficulty: opts.hit_difficulty ?? 1,
    base_hp: opts.base_health ?? 60,
    drench_capacity: opts.drench_capacity ?? 0,
    main_part: mainPart,
    connected_to: connectedTo,
    opposite_part: oppositePart,
    side: opts.side ?? "both",
  };
  if (nameMultiple !== undefined) out.name_multiple = nameMultiple;
  if (accusativeMultiple !== undefined) {
    out.accusative_multiple = accusativeMultiple;
  }
  if (hpBarText !== undefined) out.hp_bar_ui_text = hpBarText;

  copyMappedFields(opts, out, {
    limb: "is_limb",
    vital: "is_vital",
    legacy_id: "legacy_id",
    similar_body_part: "similar_bodypart",
    winded_effect: "windage_effect",
    no_power_effect: "no_power_effect",
    heal_bonus: "heal_bonus",
    mend_rate: "mend_rate",
    drench_increment: "drench_increment",
    drying_rate: "drying_rate",
    wet_morale: "wet_morale",
    ugliness: "ugliness",
    ugliness_mandatory: "ugliness_mandatory",
    environmental_protection: "env_protection",
    smash_efficiency: "smash_efficiency",
    pain_multiplier: "pain_mod",
    hot_morale: "hot_morale_mod",
    cold_morale: "cold_morale_mod",
    feels_discomfort: "feels_discomfort",
    squeamish_penalty: "squeamish_penalty",
    bionic_slots: "bionic_slots",
    encumbrance_threshold: "encumbrance_threshold",
    encumbrance_limit: "encumbrance_limit",
    health_limit: "health_limit",
    technique_encumbrance_limit: "technique_encumbrance_limit",
    bmi_encumbrance_threshold: "bmi_encumbrance_threshold",
    bmi_encumbrance_scalar: "bmi_encumbrance_scalar",
    power_efficiency: "power_efficiency",
  });

  if (opts.fire_warmth_c !== undefined) {
    out.fire_warmth_bonus = Math.round(opts.fire_warmth_c * 500);
  }
  if (
    opts.minimum_temperature_c !== undefined ||
    opts.maximum_temperature_c !== undefined
  ) {
    out.temp_mod = [
      Math.round((opts.minimum_temperature_c ?? 0) * 500),
      Math.round((opts.maximum_temperature_c ?? 0) * 500),
    ];
  }
  const smashMsg = txNonEmpty(opts.smash_message);
  if (smashMsg !== undefined) out.smash_message = smashMsg;

  if (isPlainObject(opts.health_scaling)) {
    const hs = {};
    copyMappedFields(opts.health_scaling, hs, {
      strength: "str_mod",
      dexterity: "dex_mod",
      intelligence: "int_mod",
      perception: "per_mod",
      health: "health_mod",
    });
    out.stat_hp_mods = hs;
  }

  const subParts = [];
  const limbTypes = [];
  const armor = {};
  const unarmedDamage = [];
  const condFlags = [];
  const techniques = [];
  const encPerWeight = [];
  const hitEffects = [];
  const flags = [];
  const limbScores = [];
  const qualities = [];

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "name":
        out.name = tx(a1);
        break;
      case "plural_name": {
        const v = txNonEmpty(a1);
        if (v !== undefined) out.name_multiple = v;
        break;
      }
      case "accusative":
        out.accusative = tx(a1);
        break;
      case "plural_accusative": {
        const v = txNonEmpty(a1);
        if (v !== undefined) out.accusative_multiple = v;
        break;
      }
      case "heading":
        out.heading = tx(a1);
        break;
      case "plural_heading":
        out.heading_multiple = tx(a1);
        break;
      case "encumbrance_text":
        out.encumbrance_text = tx(a1);
        break;
      case "hp_bar_text": {
        const v = txNonEmpty(a1);
        if (v !== undefined) out.hp_bar_ui_text = v;
        break;
      }
      case "sub_part":
        subParts.push(a1);
        break;
      case "limb_type":
        limbTypes.push([a1, a2 ?? 1]);
        break;
      case "armor":
        armor[a1] = a2;
        break;
      case "unarmed_damage": {
        const du = { damage_type: a1, amount: a2 };
        if (a3) du.armor_penetration = a3;
        unarmedDamage.push(du);
        break;
      }
      case "conditional_flag":
        pushUnique(condFlags, a1);
        break;
      case "technique":
        pushUnique(techniques, a1);
        break;
      case "weight_encumbrance":
        encPerWeight.push({
          weight: milligramsToMass(a1),
          encumbrance: a2,
        });
        break;
      case "hit_effect":
        if (isPlainObject(a1)) {
          const he = { id: a1.id };
          copyMappedFields(a1, he, {
            global: "global",
            damage_type: "dmg_type",
            damage_threshold: "dmg_threshold",
            scale_increment: "dmg_scale_increment",
            chance: "chance",
            chance_scaling: "chance_dmg_scaling",
            intensity: "intensity",
            intensity_scaling: "intensity_dmg_scaling",
            max_intensity: "max_intensity",
            duration: "duration",
            duration_scaling: "duration_dmg_scaling",
            max_duration: "max_duration",
          });
          hitEffects.push(he);
        }
        break;
      case "flag":
        pushUnique(flags, a1);
        break;
      case "limb_score":
        limbScores.push(a3 !== undefined && a3 !== a2 ? [a1, a2, a3] : [a1, a2]);
        break;
      case "quality": {
        const q = { id: a1, level: a2 };
        if (a3) q.disable_percent = a3;
        qualities.push(q);
        break;
      }
      default:
        break;
    }
  }

  if (subParts.length) out.sub_parts = subParts;
  if (limbTypes.length) {
    let bestType = limbTypes[0][0];
    let bestWeight = -1;
    for (const [kind, w] of limbTypes) {
      if (w > bestWeight) {
        bestWeight = w;
        bestType = kind;
      }
    }
    out.limb_type = bestType;
    out.limb_types =
      limbTypes.length === 1 && limbTypes[0][1] === 1
        ? limbTypes[0][0]
        : limbTypes;
  }
  if (Object.keys(armor).length) out.armor = armor;
  if (unarmedDamage.length) out.unarmed_damage = unarmedDamage;
  if (condFlags.length) out.conditional_flags = condFlags;
  if (techniques.length) out.techniques = techniques;
  if (encPerWeight.length) out.encumbrance_per_weight = encPerWeight;
  if (hitEffects.length) out.effects_on_hit = hitEffects;
  if (flags.length) out.flags = flags;
  if (limbScores.length) out.limb_scores = limbScores;
  if (qualities.length) out.qualities = qualities;

  return finalizeRecord(rec, out);
}

function normSubBodyPart(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const id = opts.id ?? "";
  const out = {
    type: "sub_body_part",
    id,
    name: opts.name !== undefined ? tx(opts.name) : "",
    parent: opts.parent ?? "",
    side: opts.side ?? "both",
    opposite: opts.opposite || id,
  };
  const nameMultiple = txNonEmpty(opts.plural_name);
  if (nameMultiple !== undefined) out.name_multiple = nameMultiple;
  copyMappedFields(opts, out, {
    secondary: "secondary",
    maximum_coverage: "max_coverage",
    similar_body_part: "similar_bodypart",
  });

  const locsUnder = Array.isArray(opts.locations_under)
    ? [...opts.locations_under]
    : [];
  let hasLocsUnder = Array.isArray(opts.locations_under);
  const unarmedDamage = [];

  for (const [m, a1, a2] of calls) {
    if (m === "name") out.name = tx(a1);
    else if (m === "plural_name") {
      const v = txNonEmpty(a1);
      if (v !== undefined) out.name_multiple = v;
    } else if (m === "location_under") {
      hasLocsUnder = true;
      locsUnder.push(a1);
    } else if (m === "unarmed_damage") {
      unarmedDamage.push({ damage_type: a1, amount: a2 });
    }
  }
  if (hasLocsUnder) out.locations_under = locsUnder;
  if (unarmedDamage.length) out.unarmed_damage = unarmedDamage;

  return finalizeRecord(rec, out);
}

function normDamageType(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "damage_type",
    id: opts.id,
    name: opts.name !== undefined ? tx(opts.name) : opts.id ?? "",
  };
  copyMappedFields(opts, out, {
    skill: "skill",
    magic_color: "magic_color",
    physical: "physical",
    melee_only: "melee_only",
    edged: "edged",
    environmental: "environmental",
    material_required: "material_required",
    monster_difficulty: "mon_difficulty",
    no_resist: "no_resist",
    bash_conversion_factor: "bash_conversion_factor",
    melee_crit_dmg_mult: "melee_crit_dmg_mult",
    melee_crit_dmg_mult_per_skill: "melee_crit_dmg_mult_per_skill",
    melee_crit_armor_mult: "melee_crit_armor_mult",
    melee_crit_armor_penetration: "melee_crit_armor_penetration",
  });

  const charFlags = [];
  const monFlags = [];
  for (const [m, a1, a2] of calls) {
    if (m === "derived") out.derived_from = [a1, a2];
    else if (m === "immune_character_flag") pushUnique(charFlags, a1);
    else if (m === "immune_monster_flag") pushUnique(monFlags, a1);
  }
  if (charFlags.length || monFlags.length) {
    out.immune_flags = {};
    if (charFlags.length) out.immune_flags.character = charFlags;
    if (monFlags.length) out.immune_flags.monster = monFlags;
  }

  return finalizeRecord(rec, out);
}

const DAMAGE_INFO_SECTION_MAP = {
  bionic: "bionic_info",
  protection: "protection_info",
  pet_protection: "pet_prot_info",
  melee: "melee_combat_info",
  ablative: "ablative_info",
};

function normDamageInfoOrder(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = {
    type: "damage_info_order",
    id: opts.id,
  };
  if (opts.display !== undefined) out.info_display = opts.display;
  const verb = txNonEmpty(opts.verb);
  if (verb !== undefined) out.verb = verb;

  for (const [m, sec, order, showType] of calls) {
    if (m === "section" && DAMAGE_INFO_SECTION_MAP[sec]) {
      out[DAMAGE_INFO_SECTION_MAP[sec]] = {
        order,
        show_type: showType ?? true,
      };
    }
  }
  return finalizeRecord(rec, out);
}

function normAddictionType(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "addiction_type" };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.type_name !== undefined) out.type_name = tx(opts.type_name);
  if (opts.description !== undefined) out.description = tx(opts.description);
  copyMappedFields(opts, out, {
    craving_morale: "craving_morale",
    builtin: "builtin",
    sated: "sated",
    satisfying_effects: "satisfying_effects",
  });
  if (out.sated === undefined && opts.sated_turns !== undefined) {
    out.sated = turnsToDuration(opts.sated_turns);
  }
  if (!out["copy-from"] && !out.abstract) {
    if (out.name === undefined) out.name = "";
    if (out.type_name === undefined) out.type_name = "";
    if (out.description === undefined) out.description = "";
  }
  return finalizeRecord(rec, out);
}

function normAchievementOrConduct(rec, typeName) {
  const opts = rec.opts ?? {};
  const out = { type: typeName };
  applyInheritance(opts, out);

  if (opts.name !== undefined) out.name = tx(opts.name);
  if (opts.description !== undefined) out.description = tx(opts.description);
  copyMappedFields(opts, out, {
    hidden_by: "hidden_by",
    manual: "manually_given",
  });
  if (isPlainObject(opts.time_limit)) {
    out.time_constraint = {
      since: opts.time_limit.since,
      is: opts.time_limit.comparison,
      target: opts.time_limit.duration,
    };
  }
  if (Array.isArray(opts.requirements)) {
    out.requirements = opts.requirements.map((req) => {
      const ro = {
        event_statistic: req.statistic ?? req.event_statistic,
        is: req.comparison ?? req.is,
      };
      if (req.visibility !== undefined) ro.visible = req.visibility;
      if (req.description !== undefined) ro.description = tx(req.description);
      if (isPlainObject(req.target)) {
        ro.target = [req.target.type, req.target.value];
      } else if (typeof req.target === "boolean") {
        ro.target = req.target ? 1 : 0;
      } else if (req.target !== undefined) {
        ro.target = req.target;
      }
      return ro;
    });
  } else if (!out["copy-from"] && !out.abstract) {
    out.requirements = [];
  }
  if (!out["copy-from"] && !out.abstract && out.name === undefined) {
    out.name = "";
  }
  return finalizeRecord(rec, out);
}

function normEventStatistic(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "event_statistic",
    id: opts.id,
    stat_type: opts.statistic_type ?? opts.stat_type ?? "count",
  };
  if (opts.field) out.field = opts.field;
  if (opts.event_type) out.event_type = opts.event_type;
  else if (opts.event_transformation) {
    out.event_transformation = opts.event_transformation;
  }

  const sg = txPlainString(opts.description);
  const pl = txPlainString(opts.description_plural);
  if (sg && pl) {
    out.description = sg === pl ? { str_sp: sg } : { str: sg, str_pl: pl };
  } else if (sg) {
    out.description = sg;
  }
  return finalizeRecord(rec, out);
}

function normSpawnEntry(val) {
  if (typeof val === "string") return val;
  if (!isPlainObject(val)) return val;
  const out = {};
  copyMappedFields(val, out, {
    item: "item",
    group: "group",
    variant: "variant",
    ammo_item: "ammo-item",
    "ammo-item": "ammo-item",
    container_item: "container-item",
    "container-item": "container-item",
    entry_wrapper: "entry-wrapper",
    "entry-wrapper": "entry-wrapper",
    probability: "prob",
    prob: "prob",
    custom_flags: "custom-flags",
    "custom-flags": "custom-flags",
    contents_items: "contents-item",
    "contents-item": "contents-item",
    contents_groups: "contents-group",
    "contents-group": "contents-group",
    count: "count",
    charges: "charges",
    damage: "damage",
  });
  return out;
}

function normProfessionLoadout(loadout) {
  if (typeof loadout === "string") return loadout;
  if (!isPlainObject(loadout)) return undefined;
  if (Array.isArray(loadout.legacy)) {
    return loadout.legacy.map((v) =>
      typeof v === "string" ? v : [v.item, v.snippet],
    );
  }
  const out = {};
  copyMappedFields(loadout, out, {
    ammo_chance: "ammo",
    magazine_chance: "magazine",
  });
  if (Array.isArray(loadout.entries)) {
    out.entries = loadout.entries.map(normSpawnEntry);
  }
  if (Array.isArray(loadout.items)) {
    out.items = loadout.items.map(normSpawnEntry);
  }
  return out;
}

function normProfessionText(opts, baseKey, maleKey, femaleKey) {
  if (isPlainObject(opts[baseKey]) && ("male" in opts[baseKey] || "female" in opts[baseKey])) {
    return {
      male: txPlainString(opts[baseKey].male) ?? "",
      female: txPlainString(opts[baseKey].female) ?? "",
    };
  }
  const common = opts[baseKey] !== undefined ? tx(opts[baseKey]) : undefined;
  const male = opts[maleKey] !== undefined ? tx(opts[maleKey]) : undefined;
  const female =
    opts[femaleKey] !== undefined ? tx(opts[femaleKey]) : undefined;
  if (male !== undefined || female !== undefined) {
    const m = txPlainString(male ?? common) ?? "";
    const f = txPlainString(female ?? common) ?? "";
    return m === f ? m : { male: m, female: f };
  }
  return common;
}

function normProfession(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];
  const out = { type: "profession" };
  applyInheritance(opts, out);

  const nm = normProfessionText(opts, "name", "name_male", "name_female");
  if (nm !== undefined) out.name = nm;
  const desc = normProfessionText(
    opts,
    "description",
    "description_male",
    "description_female",
  );
  if (desc !== undefined) out.description = desc;

  copyMappedFields(opts, out, {
    subtype: "subtype",
    npc_background: "npc_background",
    vehicle: "vehicle",
    no_bonus: "no_bonus",
    points: "points",
    age_lower: "age_lower",
    age_upper: "age_upper",
    starting_cash: "starting_cash",
    martial_art_choice_count: "starting_styles_choices_amount",
    starting_styles_choices_amount: "starting_styles_choices_amount",
    allow_npc: "chargen_allow_npc",
    chargen_allow_npc: "chargen_allow_npc",
    hobbies_whitelist: "whitelist_hobbies",
    whitelist_hobbies: "whitelist_hobbies",
    hard_requirement: "hard_requirement",
  });

  const flags = [...(opts.flags ?? [])];
  const cbms = [...(opts.bionics ?? opts.cbms ?? [])];
  const proficiencies = [...(opts.proficiencies ?? [])];
  const recipes = [...(opts.recipes ?? [])];
  const traits = (opts.traits ?? []).map((t) =>
    isPlainObject(t)
      ? t.variant
        ? { trait: t.id ?? t.trait, variant: t.variant }
        : (t.id ?? t.trait)
      : t,
  );
  const forbiddenTraits = [...(opts.forbidden_traits ?? [])];
  const hobbies = [...(opts.hobbies ?? [])];
  const styles = [...(opts.martial_arts ?? opts.starting_styles ?? [])];
  const styleChoices = [
    ...(opts.martial_art_choices ?? opts.starting_styles_choices ?? []),
  ];
  const missions = [...(opts.missions ?? [])];
  const requirements =
    typeof opts.requirements === "string"
      ? [opts.requirements]
      : [...(opts.requirements ?? [])];
  const skills = (opts.skills ?? []).map((s) => ({
    level: s.level ?? 0,
    name: s.id ?? s.name,
  }));
  const addictions = (opts.addictions ?? []).map((a) => ({
    type: a.id ?? a.type,
    intensity: a.intensity ?? 1,
  }));
  const pets = (opts.pets ?? []).map((p) => ({
    name: p.monster ?? p.id ?? p.name,
    amount: p.count ?? p.amount ?? 1,
  }));
  const spells = (opts.spells ?? []).map((s) => ({
    id: s.id ?? s.spell,
    level: s.level ?? 0,
  }));

  if (isPlainObject(opts.items)) {
    const items = {};
    for (const g of ["both", "male", "female"]) {
      if (opts.items[g] !== undefined) {
        items[g] = normProfessionLoadout(opts.items[g]);
      }
    }
    out.items = items;
  } else if (opts.items_both || opts.items_male || opts.items_female) {
    const items = {};
    if (opts.items_both && opts.items_both !== "EMPTY_GROUP") {
      items.both = opts.items_both;
    }
    if (opts.items_male && opts.items_male !== "EMPTY_GROUP") {
      items.male = opts.items_male;
    }
    if (opts.items_female && opts.items_female !== "EMPTY_GROUP") {
      items.female = opts.items_female;
    }
    if (Object.keys(items).length) out.items = items;
  }

  if (Array.isArray(opts.extend_skills)) {
    out.extend = {
      skills: opts.extend_skills.map((s) => ({
        level: s.level ?? 0,
        name: s.id ?? s.name,
      })),
    };
  }

  for (const call of calls) {
    const [m, a1, a2, a3] = call;
    switch (m) {
      case "items": {
        const items = {};
        if (a1 && a1 !== "EMPTY_GROUP") items.both = a1;
        if (a2 && a2 !== "EMPTY_GROUP") items.male = a2;
        if (a3 && a3 !== "EMPTY_GROUP") items.female = a3;
        if (Object.keys(items).length) out.items = items;
        break;
      }
      case "requirement":
        pushUnique(requirements, a1);
        break;
      case "skill":
        skills.push({ level: a2 ?? 0, name: a1 });
        break;
      case "addiction":
        addictions.push({ type: a1, intensity: a2 ?? 1 });
        break;
      case "cbm":
        pushUnique(cbms, a1);
        break;
      case "proficiency":
        pushUnique(proficiencies, a1);
        break;
      case "recipe":
        pushUnique(recipes, a1);
        break;
      case "trait":
        traits.push(a2 ? { trait: a1, variant: a2 } : a1);
        break;
      case "forbid_trait":
        pushUnique(forbiddenTraits, a1);
        break;
      case "flag":
        pushUnique(flags, a1);
        break;
      case "hobby":
        pushUnique(hobbies, a1);
        break;
      case "martial_art":
        pushUnique(styles, a1);
        break;
      case "martial_art_choice":
        pushUnique(styleChoices, a1);
        break;
      case "pet":
        pets.push({ name: a1, amount: a2 ?? 1 });
        break;
      case "spell":
        spells.push({ id: a1, level: a2 ?? 0 });
        break;
      case "mission":
        pushUnique(missions, a1);
        break;
      default:
        break;
    }
  }

  if (flags.length) out.flags = flags;
  if (cbms.length) out.CBMs = cbms;
  if (proficiencies.length) out.proficiencies = proficiencies;
  if (recipes.length) out.recipes = recipes;
  if (traits.length) out.traits = traits;
  if (forbiddenTraits.length) out.forbidden_traits = forbiddenTraits;
  if (hobbies.length) out.hobbies = hobbies;
  if (styles.length) out.starting_styles = styles;
  if (styleChoices.length) out.starting_styles_choices = styleChoices;
  if (missions.length) out.missions = missions;
  if (requirements.length) {
    out.requirement =
      typeof opts.requirements === "string" && requirements.length === 1
        ? requirements[0]
        : requirements;
  }
  if (skills.length) out.skills = skills;
  if (addictions.length) out.addictions = addictions;
  if (pets.length) out.pets = pets;
  if (spells.length) out.spells = spells;

  return finalizeRecord(rec, out);
}

function applyScenarioLists(src, dst) {
  copyMappedFields(src, dst, {
    professions: "professions",
    hobbies: "hobbies",
    traits: "traits",
    allowed_traits: "traits",
    forced_traits: "forced_traits",
    forbidden_traits: "forbidden_traits",
    locations: "allowed_locs",
    allowed_locs: "allowed_locs",
    flags: "flags",
    missions: "missions",
  });
}

const SCENARIO_HOOK_ONLY_KEYS = new Set([
  "id",
  "inherits",
  "on_start",
  "start_handler",
]);

function normScenario(rec) {
  const opts = rec.opts ?? {};
  const calls = rec.calls ?? [];

  // Skip pure runtime on_start bindings (`inherits === id` with no JSON fields)
  // so they do not overwrite the base scenario with a self-referential copy-from.
  if (
    rec.kind &&
    opts.id &&
    opts.inherits === opts.id &&
    Object.keys(opts).every((k) => SCENARIO_HOOK_ONLY_KEYS.has(k)) &&
    calls.every((c) => c[0] === "on_start")
  ) {
    return [];
  }

  const out = { type: "scenario" };
  applyInheritance(opts, out);
  if (
    !out["copy-from"] &&
    typeof opts.inherits === "string" &&
    opts.inherits.length > 0
  ) {
    out["copy-from"] = opts.inherits;
  }

  if (opts.name !== undefined || opts.female_name !== undefined) {
    const m = txPlainString(opts.name);
    const f = txPlainString(opts.female_name);
    if (m !== undefined && f !== undefined && m !== f) {
      out.name = { male: m, female: f };
    } else {
      out.name = m ?? f;
    }
  }
  if (opts.description !== undefined || opts.female_description !== undefined) {
    const m = txPlainString(opts.description);
    const f = txPlainString(opts.female_description);
    if (m !== undefined && f !== undefined && m !== f) {
      out.description = { male: m, female: f };
    } else {
      out.description = m ?? f;
    }
  }
  if (opts.start_name !== undefined) {
    out.start_name = txPlainString(opts.start_name);
  }

  copyMappedFields(opts, out, {
    map_extra: "map_extra",
    vehicle: "vehicle",
    requirement: "requirement",
    blacklist_professions: "blacklist_professions",
    blacklist: "blacklist_professions",
    add_professions: "add_professions",
    extra_professions: "add_professions",
    whitelist_hobbies: "whitelist_hobbies",
    hard_requirement: "hard_requirement",
    reveal_locale: "reveal_locale",
    points: "points",
    initial_visibility: "distance_initial_visibility",
    distance_initial_visibility: "distance_initial_visibility",
  });

  applyScenarioLists(opts, out);
  for (const op of ["extend", "delete"]) {
    if (isPlainObject(opts[op])) {
      const sub = {};
      applyScenarioLists(opts[op], sub);
      out[op] = sub;
    }
  }
  for (const df of ["start_of_cataclysm", "start_of_game"]) {
    if (isPlainObject(opts[df])) {
      const d = {};
      copyMappedFields(opts[df], d, {
        hour: "hour",
        day: "day",
        year: "year",
        season: "season",
      });
      out[df] = d;
    }
  }
  if (isPlainObject(opts.origin_offset)) {
    out.origin_offset = [opts.origin_offset.x, opts.origin_offset.y];
  } else if (Array.isArray(opts.origin_offset)) {
    out.origin_offset = opts.origin_offset;
  }
  if (Array.isArray(opts.surround_groups)) {
    out.surround_groups = opts.surround_groups.map((g) =>
      Array.isArray(g) ? g : [g.group, g.expected_points],
    );
  }

  for (const [m, a1] of calls) {
    if (m === "location") {
      out.allowed_locs = out.allowed_locs ?? [];
      pushUnique(out.allowed_locs, a1);
    } else if (m === "profession") {
      out.professions = out.professions ?? [];
      pushUnique(out.professions, a1);
    } else if (m === "allowed_trait") {
      out.traits = out.traits ?? [];
      pushUnique(out.traits, a1);
    } else if (m === "forced_trait") {
      out.forced_traits = out.forced_traits ?? [];
      pushUnique(out.forced_traits, a1);
    } else if (m === "forbidden_trait") {
      out.forbidden_traits = out.forbidden_traits ?? [];
      pushUnique(out.forbidden_traits, a1);
    } else if (m === "flag") {
      out.flags = out.flags ?? [];
      pushUnique(out.flags, a1);
    } else if (m === "requirement") {
      out.requirement = a1;
    }
  }

  return finalizeRecord(rec, out);
}

/* ========================================================================== *
 * MAIN DISPATCH                                                              *
 * ========================================================================== */

const OP_HANDLERS = {
  define_monster: normStaticMonster,
  define_monster_attack: normMonsterAttack,
  define_monster_faction: normMonsterFaction,
  define_harvest: normHarvest,
  define_mutation: normStaticMutation,
  define_mutation_type: normMutationType,
  define_trait_group: normTraitGroup,
  define_spell: normSpell,
  define_martial_art: normMartialArt,
  define_technique: normTechnique,
  define_proficiency: normProficiency,
  define_proficiency_category: normProficiencyCategory,
  define_addiction_type: normAddictionType,
  define_achievement: (rec) => normAchievementOrConduct(rec, "achievement"),
  define_conduct: (rec) => normAchievementOrConduct(rec, "conduct"),
  define_profession: normProfession,
  define_scenario: normScenario,
};

const KIND_HANDLERS = {
  Monster: normBuilderMonster,
  upsert_monster: normBuilderMonster,
  edit_monster: normBuilderMonster,
  MonsterGroup: normMonsterGroup,
  MonsterFlag: normMonsterFlag,
  edit_monster_flag: normMonsterFlag,
  Species: normSpecies,
  edit_species: normSpecies,
  HarvestDropType: normHarvestDropType,
  edit_harvest_drop_type: normHarvestDropType,
  Mutation: normBuilderMutation,
  upsert_mutation: normBuilderMutation,
  edit_mutation: normBuilderMutation,
  MutationCategory: normMutationCategory,
  edit_mutation_category: normMutationCategory,
  Bionic: normBionic,
  Spell: normSpell,
  upsert_spell: normSpell,
  Technique: normTechnique,
  EffectType: normEffectType,
  upsert_effect_type: normEffectType,
  edit_effect_type: normEffectType,
  Enchantment: normEnchantment,
  upsert_enchantment: normEnchantment,
  Skill: normSkill,
  edit_skill: normSkill,
  BodyPart: normBodyPart,
  edit_body_part: normBodyPart,
  SubBodyPart: normSubBodyPart,
  edit_sub_body_part: normSubBodyPart,
  DamageType: normDamageType,
  edit_damage_type: normDamageType,
  DamageInfoOrder: normDamageInfoOrder,
  edit_damage_info_order: normDamageInfoOrder,
  AddictionType: normAddictionType,
  edit_addiction_type: normAddictionType,
  EventStatistic: normEventStatistic,
  edit_event_statistic: normEventStatistic,
  Profession: normProfession,
  Scenario: normScenario,
};

export function normalizeDomainRecord(rec) {
  if (!rec || typeof rec !== "object") return null;
  if (rec.kind && KIND_HANDLERS[rec.kind]) {
    return KIND_HANDLERS[rec.kind](rec);
  }
  if (rec.op && OP_HANDLERS[rec.op]) {
    return OP_HANDLERS[rec.op](rec);
  }
  return null;
}

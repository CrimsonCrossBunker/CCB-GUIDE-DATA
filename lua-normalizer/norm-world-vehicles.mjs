/**
 * Domain normalizer for World, Mapgen, Overmap, and Vehicle records:
 * - terrain, furniture, trap, field_type, ter_furn_transform, ascii_art,
 *   rotatable_symbol, emit
 * - vehicle_part, vehicle, vehicle_group
 * - mapgen, palette, overmap_terrain, overmap_special, city_building,
 *   overmap_location
 */

import {
  applyCommonInheritance,
  copyMappedFields,
  formatFilename,
  gramsToMass,
  isPlainObject,
  mlToVolume,
  normText,
  turnsToDuration,
} from "./helpers.mjs";

/**
 * Final pass ensuring no raw LocalizedText `{ __t: ... }` markers or
 * `"__lua_fn__"` sentinels ever leak into returned JSON objects.
 */
function deepSanitize(val) {
  if (val === "__lua_fn__" || val === undefined) return undefined;
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    const out = [];
    for (let i = 0; i < val.length; i++) {
      const cleaned = deepSanitize(val[i]);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (typeof val.__t === "string") {
    return normText(val);
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (v === undefined || v === "__lua_fn__") continue;
    const cleaned = deepSanitize(v);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

function asStringArray(val) {
  if (Array.isArray(val)) return [...val];
  if (typeof val === "string") return [val];
  return undefined;
}

function isEmptyLuaTable(v) {
  return Array.isArray(v) && v.length === 0;
}

function isObjOrEmptyTable(v) {
  return isPlainObject(v) || isEmptyLuaTable(v);
}

function asObj(v) {
  return isPlainObject(v) ? v : {};
}

function normColorGradingMask(mask) {
  if (mask === null) return null;
  if (!isPlainObject(mask)) return undefined;
  const out = {};
  if (mask.color !== undefined) out.color = mask.color;
  if (mask.intensity !== undefined && mask.intensity !== 1) {
    out.intensity = mask.intensity;
  }
  if (mask.opacity !== undefined && mask.opacity !== 1) {
    out.opacity = mask.opacity;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Terrain, Furniture, Traps, Fields, Transforms, Art, Symbols, Emissions
// ---------------------------------------------------------------------------

function normTileDropEntry(entry) {
  if (typeof entry === "string") return entry;
  if (!isPlainObject(entry)) return undefined;
  const out = {};
  copyMappedFields(entry, out, {
    item: "item",
    group: "group",
    contents_group: "contents-group",
    "contents-group": "contents-group",
    variant: "variant",
    chance: "prob",
    prob: "prob",
    count: "count",
    charges: "charges",
    damage: "damage",
  });
  if (Array.isArray(entry.distribution)) {
    out.distribution = entry.distribution
      .map(normTileDropEntry)
      .filter((x) => x !== undefined);
  }
  if (Array.isArray(entry.collection)) {
    out.collection = entry.collection
      .map(normTileDropEntry)
      .filter((x) => x !== undefined);
  }
  return out;
}

function normTileDrops(drops) {
  if (typeof drops === "string") return drops;
  if (Array.isArray(drops)) {
    return drops.map(normTileDropEntry).filter((x) => x !== undefined);
  }
  return undefined;
}

function normTileBashFields(b, out = {}) {
  if (!isPlainObject(b)) return out;
  copyMappedFields(b, out, {
    profile: "profile",
    terrain: "ter_set",
    ter_set: "ter_set",
    terrain_from_above: "ter_set_bashed_from_above",
    ter_set_bashed_from_above: "ter_set_bashed_from_above",
    furniture: "furn_set",
    furn_set: "furn_set",
    minimum_strength: "str_min",
    str_min: "str_min",
    maximum_strength: "str_max",
    str_max: "str_max",
    minimum_strength_blocked: "str_min_blocked",
    str_min_blocked: "str_min_blocked",
    maximum_strength_blocked: "str_max_blocked",
    str_max_blocked: "str_max_blocked",
    minimum_strength_supported: "str_min_supported",
    str_min_supported: "str_min_supported",
    maximum_strength_supported: "str_max_supported",
    str_max_supported: "str_max_supported",
    explosive: "explosive",
    volume: "sound_vol",
    sound_vol: "sound_vol",
    failure_volume: "sound_fail_vol",
    sound_fail_vol: "sound_fail_vol",
    collapse_radius: "collapse_radius",
    destroy_only: "destroy_only",
    bash_below: "bash_below",
    tent_centers: "tent_centers",
    hit_field: "hit_field",
    destroyed_field: "destroyed_field",
  });
  const snd = normText(b.sound);
  if (snd !== undefined) out.sound = snd;
  const sndFail = normText(b.failure_sound ?? b.sound_fail);
  if (sndFail !== undefined) out.sound_fail = sndFail;
  const items = normTileDrops(b.drops ?? b.items);
  if (items !== undefined) out.items = items;
  return out;
}

function normTileDeconstruct(d) {
  if (!isPlainObject(d)) return undefined;
  const out = {};
  copyMappedFields(d, out, {
    terrain: "ter_set",
    ter_set: "ter_set",
    furniture: "furn_set",
    furn_set: "furn_set",
    deconstruct_above: "deconstruct_above",
  });
  const items = normTileDrops(d.drops ?? d.items);
  if (items !== undefined) out.items = items;
  if (isPlainObject(d.practice)) {
    const sk = {};
    copyMappedFields(d.practice, sk, {
      id: "skill",
      skill: "skill",
      minimum: "min",
      min: "min",
      maximum: "max",
      max: "max",
      multiplier: "multiplier",
    });
    out.skill = sk;
  }
  return out;
}

function normTileToolAction(act) {
  if (!isPlainObject(act)) return undefined;
  const out = {};
  copyMappedFields(act, out, {
    duration: "duration",
    result: "result",
  });
  const msg = normText(act.message);
  if (msg !== undefined) out.message = msg;
  const snd = normText(act.sound);
  if (snd !== undefined) out.sound = snd;
  if (Array.isArray(act.byproducts)) {
    out.byproducts = act.byproducts.map((bp) => {
      const b = {};
      if (bp.item !== undefined) b.item = bp.item;
      if (bp.count !== undefined) b.count = bp.count;
      return b;
    });
  }
  const prySrc = act.prying ?? act.prying_data;
  if (isObjOrEmptyTable(prySrc)) {
    const src = asObj(prySrc);
    const pd = {};
    copyMappedFields(src, pd, {
      difficulty: "difficulty",
      prying_level: "prying_level",
      prying_nails: "prying_nails",
      noisy: "noisy",
      alarm: "alarm",
      breakable: "breakable",
    });
    const fail = normText(src.failure);
    if (fail !== undefined) pd.failure = fail;
    out.prying_data = pd;
  }
  return out;
}

function normTileWorkbench(wb) {
  if (!isPlainObject(wb)) return undefined;
  const out = {};
  if (wb.multiplier !== undefined) out.multiplier = wb.multiplier;
  const mass =
    wb.mass !== undefined
      ? wb.mass
      : wb.mass_grams !== undefined
        ? gramsToMass(wb.mass_grams)
        : undefined;
  if (mass !== undefined) out.mass = mass;
  const vol =
    wb.volume !== undefined
      ? wb.volume
      : wb.volume_ml !== undefined
        ? mlToVolume(wb.volume_ml)
        : undefined;
  if (vol !== undefined) out.volume = vol;
  return out;
}

function normTileExamine(opts, out) {
  if (isPlainObject(opts.appliance_conversion)) {
    const ea = { type: "appliance_convert" };
    copyMappedFields(opts.appliance_conversion, ea, {
      item: "item",
      furniture: "furn_set",
      terrain: "ter_set",
    });
    out.examine_action = ea;
  } else if (isPlainObject(opts.card_reader)) {
    const cr = opts.card_reader;
    const ea = { type: "cardreader" };
    copyMappedFields(cr, ea, {
      mapgen_id: "mapgen_id",
      radius: "radius",
      omt_allowed_radius: "omt_allowed_radius",
      consume_card: "consume_card",
      allow_hacking: "allow_hacking",
      despawn_monsters: "despawn_monsters",
      query: "query",
      flags: "flags",
      terrain_changes: "terrain_changes",
      furniture_changes: "furn_changes",
    });
    const qm = normText(cr.query_message);
    if (qm !== undefined) ea.query_msg = qm;
    const sm = normText(cr.success_message);
    if (sm !== undefined) ea.success_msg = sm;
    const rm = normText(cr.redundant_message);
    if (rm !== undefined) ea.redundant_msg = rm;
    out.examine_action = ea;
  } else if (isPlainObject(opts.mortar)) {
    const m = opts.mortar;
    const ea = { type: "mortar" };
    copyMappedFields(m, ea, {
      ammo: "ammo",
      range: "range",
      flight_time: "flight_time",
      aim_duration: "aim_duration",
      aim_deviation: "aim_deviation",
    });
    const fm = normText(m.condition_fail_msg);
    if (fm !== undefined) ea.condition_fail_msg = fm;
    out.examine_action = ea;
  } else if (
    opts.builtin_examine !== undefined &&
    opts.builtin_examine !== ""
  ) {
    out.examine_action = opts.builtin_examine;
  }
}

function applyTileShared(opts, out) {
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    looks_like: "looks_like",
    curtain_transform: "curtain_transform",
    base_item: "item",
    lockpick_result: "lockpick_result",
    open: "open",
    close: "close",
    coverage: "coverage",
    comfort: "comfort",
    floor_bedding_warmth: "floor_bedding_warmth",
    light_emitted: "light_emitted",
    flags: "flags",
    emissions: "emissions",
    max_volume: "max_volume",
    symbol: "symbol",
    color: "color",
    background_color: "bgcolor",
    bgcolor: "bgcolor",
    connect_groups: "connect_groups",
    connects_to: "connects_to",
    rotates_to: "rotates_to",
    light_color: "light_color",
  });
  if (out.max_volume === undefined && opts.max_volume_ml !== undefined) {
    out.max_volume = mlToVolume(opts.max_volume_ml);
  }
  const name = normText(opts.name);
  if (name !== undefined) out.name = name;
  const desc = normText(opts.description);
  if (desc !== undefined) out.description = desc;
  const lpm = normText(opts.lockpick_message);
  if (lpm !== undefined) out.lockpick_message = lpm;
  if (opts.color_grading_mask !== undefined) {
    const cgm = normColorGradingMask(opts.color_grading_mask);
    if (cgm !== undefined) out.color_grading_mask = cgm;
  }
  if (isPlainObject(opts.bash)) {
    out.bash = normTileBashFields(opts.bash);
  }
  if (isPlainObject(opts.deconstruct)) {
    out.deconstruct = normTileDeconstruct(opts.deconstruct);
  }
  if (isPlainObject(opts.shoot)) {
    const sh = {};
    copyMappedFields(opts.shoot, sh, {
      chance_to_hit: "chance_to_hit",
      no_laser_destroy: "no_laser_destroy",
      reduce_damage: "reduce_damage",
      reduce_damage_laser: "reduce_damage_laser",
      destroy_damage: "destroy_damage",
    });
    out.shoot = sh;
  }
  if (isPlainObject(opts.liquid_source)) {
    const lq = {};
    copyMappedFields(opts.liquid_source, lq, {
      item: "id",
      id: "id",
      dries_to: "dries_to",
      minimum_temperature: "min_temp",
      min_temp: "min_temp",
      count: "count",
    });
    out.liquid_source = lq;
  }
  if (Array.isArray(opts.harvest_by_season)) {
    out.harvest_by_season = opts.harvest_by_season.map((h) => {
      const entry = {};
      const hid = h.harvest ?? h.id;
      if (hid !== undefined) entry.id = hid;
      const seasons = asStringArray(h.seasons);
      if (seasons !== undefined) entry.seasons = seasons;
      return entry;
    });
  }
  if (isPlainObject(opts.plant)) {
    const pl = {};
    copyMappedFields(opts.plant, pl, {
      transform: "transform",
      base: "base",
      soil_source: "soil_source",
      max_water_storage: "max_water_storage",
      growth_multiplier: "growth_multiplier",
      harvest_multiplier: "harvest_multiplier",
      water_consumption_multiplier: "water_consumption_multiplier",
    });
    out.plant_data = pl;
  }
  for (const toolKey of ["boltcut", "hacksaw", "oxytorch"]) {
    if (isPlainObject(opts[toolKey])) {
      out[toolKey] = normTileToolAction(opts[toolKey]);
    }
  }
  const prySrc = opts.prying ?? opts.pry;
  if (isPlainObject(prySrc)) {
    out.prying = normTileToolAction(prySrc);
  }
  for (const opKey of ["extend", "delete"]) {
    if (isPlainObject(opts[opKey])) {
      const ed = {};
      copyMappedFields(opts[opKey], ed, {
        flags: "flags",
        connect_groups: "connect_groups",
        connects_to: "connects_to",
        rotates_to: "rotates_to",
      });
      out[opKey] = ed;
    }
  }
  normTileExamine(opts, out);
}

function normalizeTerrain(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "terrain", __filename: formatFilename(rec) };
  applyTileShared(opts, out);
  copyMappedFields(opts, out, {
    transforms_into: "transforms_into",
    roof: "roof",
    trap: "trap",
    phase_method: "phase_method",
    move_cost: "move_cost",
    heat_radiation: "heat_radiation",
    phase_targets: "phase_targets",
    allowed_template_ids: "allowed_template_ids",
    phase_temperatures: "phase_temps",
  });
  if (isPlainObject(opts.growth)) {
    const g = {};
    copyMappedFields(opts.growth, g, {
      transform: "transform",
      growth_time: "growth_time",
      growth_multiplier: "growth_multiplier",
      fertilize_seasons: "fertilize_seasons",
    });
    out.terrain_growth = g;
  }
  if (isPlainObject(opts.fruit_climate)) {
    const fc = {};
    copyMappedFields(opts.fruit_climate, fc, {
      harvest: "harvest",
      bearing_days: "bearing_days",
      growth: "growth",
    });
    out.fruit_climate = fc;
  }
  return out;
}

function normalizeFurniture(rec) {
  const opts = rec.opts ?? {};
  const isBuilder = rec.kind === "Furniture";
  const out = { type: "furniture", __filename: formatFilename(rec) };
  applyTileShared(opts, out);
  copyMappedFields(opts, out, {
    crafting_pseudo_item: "crafting_pseudo_item",
    deployed_item: "deployed_item",
    move_cost_mod: "move_cost_mod",
    required_strength: "required_str",
    required_str: "required_str",
    fall_damage_reduction: "fall_damage_reduction",
    bonus_fire_warmth_feet: "bonus_fire_warmth_feet",
    surgery_skill_multiplier: "surgery_skill_multiplier",
    mass: "mass",
    keg_capacity: "keg_capacity",
  });
  if (out.mass === undefined && opts.mass_grams !== undefined) {
    out.mass = gramsToMass(opts.mass_grams);
  }
  if (out.keg_capacity === undefined && opts.keg_capacity_ml !== undefined) {
    out.keg_capacity = mlToVolume(opts.keg_capacity_ml);
  }
  if (isPlainObject(opts.workbench)) {
    out.workbench = normTileWorkbench(opts.workbench);
  }
  if (isBuilder) {
    if (out.move_cost_mod === undefined) out.move_cost_mod = 0;
    if (out.required_str === undefined) out.required_str = 0;
    if (out.description === undefined) out.description = "";
    if (typeof opts.deconstruct_drops === "string" && !out.deconstruct) {
      out.deconstruct = { items: opts.deconstruct_drops };
    }
    const flags = Array.isArray(out.flags) ? [...out.flags] : [];
    if (opts.transparent === true && !flags.includes("TRANSPARENT")) {
      flags.push("TRANSPARENT");
    }
    for (const call of rec.calls ?? []) {
      if (call[0] === "flag" && typeof call[1] === "string") {
        if (!flags.includes(call[1])) flags.push(call[1]);
      }
    }
    if (flags.length > 0) out.flags = flags;
  }
  return out;
}

function normalizeTrap(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "trap", __filename: formatFilename(rec) };
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    color: "color",
    symbol: "symbol",
    action: "action",
    map_regen: "map_regen",
    visibility: "visibility",
    avoidance: "avoidance",
    difficulty: "difficulty",
    trap_radius: "trap_radius",
    comfort: "comfort",
    floor_bedding_warmth: "floor_bedding_warmth",
    funnel_radius_mm: "funnel_radius",
    funnel_radius: "funnel_radius",
    trigger_weight: "trigger_weight",
    always_invisible: "always_invisible",
    benign: "benign",
  });
  if (
    out.trigger_weight === undefined &&
    opts.trigger_weight_grams !== undefined
  ) {
    out.trigger_weight = gramsToMass(opts.trigger_weight_grams);
  }
  const name = normText(opts.name);
  if (name !== undefined) out.name = name;
  const mm = normText(opts.memorial_male);
  if (mm !== undefined) out.memorial_male = mm;
  const mf = normText(opts.memorial_female);
  if (mf !== undefined) out.memorial_female = mf;
  const msgU = normText(opts.avatar_message ?? opts.trigger_message_u);
  if (msgU !== undefined) out.trigger_message_u = msgU;
  const msgNpc = normText(opts.npc_message ?? opts.trigger_message_npc);
  if (msgNpc !== undefined) out.trigger_message_npc = msgNpc;

  const drops = [];
  if (Array.isArray(opts.drops)) {
    for (const d of opts.drops) {
      if (typeof d === "string") {
        drops.push(d);
      } else if (isPlainObject(d)) {
        const entry = { item: d.item };
        if (d.quantity !== undefined) entry.quantity = d.quantity;
        if (d.charges !== undefined) entry.charges = d.charges;
        drops.push(entry);
      }
    }
  }
  const flags = Array.isArray(opts.flags) ? [...opts.flags] : [];
  let hasTriggerHandler = Boolean(opts.on_trigger || opts.trigger_handler);

  for (const call of rec.calls ?? []) {
    const [method, arg1, arg2, arg3] = call;
    if (method === "flag" && typeof arg1 === "string") {
      if (!flags.includes(arg1)) flags.push(arg1);
    } else if (method === "drop" && typeof arg1 === "string") {
      if (arg2 === undefined && arg3 === undefined) {
        drops.push(arg1);
      } else {
        const entry = { item: arg1 };
        if (arg2 !== undefined) entry.quantity = arg2;
        if (arg3 !== undefined) entry.charges = arg3;
        drops.push(entry);
      }
    } else if (method === "on_trigger") {
      hasTriggerHandler = true;
    }
  }

  if (drops.length > 0) out.drops = drops;
  if (flags.length > 0) out.flags = flags;
  if (Array.isArray(opts.extend_flags)) {
    out.extend = { flags: [...opts.extend_flags] };
  }
  if (typeof opts.spell === "string" && opts.spell !== "") {
    out.spell_data = { id: opts.spell };
  }
  if (
    opts.sound_threshold_min !== undefined ||
    opts.sound_threshold_max !== undefined
  ) {
    out.sound_threshold = [
      opts.sound_threshold_min ?? 0,
      opts.sound_threshold_max ?? 0,
    ];
  }
  if (isPlainObject(opts.vehicle)) {
    const v = opts.vehicle;
    const vd = {};
    copyMappedFields(v, vd, {
      explosion: "do_explosion",
      falling: "is_falling",
      remove_trap: "remove_trap",
      chance: "chance",
      damage: "damage",
      shrapnel: "shrapnel",
      sound_volume: "sound_volume",
      sound_type: "sound_type",
      sound_variant: "sound_variant",
      set_trap: "set_trap",
    });
    const snd = normText(v.sound);
    if (snd !== undefined) vd.sound = snd;
    if (Array.isArray(v.spawn_items)) {
      vd.spawn_items = v.spawn_items.map((it) => {
        if (typeof it === "string") return it;
        const o = { id: it.id };
        if (it.chance !== undefined) o.chance = it.chance;
        return o;
      });
    }
    out.vehicle_data = vd;
  }
  if (!out.action && hasTriggerHandler) {
    out.action = "none";
  }
  return out;
}

function normFieldImmunity(imm) {
  if (!isPlainObject(imm)) return undefined;
  const out = {};
  if (Array.isArray(imm.flags)) out.flags = [...imm.flags];
  if (Array.isArray(imm.resistances)) {
    out.body_part_env_resistance = imm.resistances.map((r) =>
      Array.isArray(r) ? r : [r.part, r.minimum],
    );
  }
  if (Array.isArray(imm.worn_flags)) {
    out.immunity_flags_worn = imm.worn_flags.map((w) =>
      Array.isArray(w) ? w : [w.part, w.flag],
    );
  }
  if (Array.isArray(imm.any_worn_flags)) {
    out.immunity_flags_worn_any = imm.any_worn_flags.map((w) =>
      Array.isArray(w) ? w : [w.part, w.flag],
    );
  }
  return out;
}

function normFieldEffect(e) {
  if (!isPlainObject(e)) return undefined;
  const out = {};
  copyMappedFields(e, out, {
    effect: "effect_id",
    effect_id: "effect_id",
    body_part: "body_part",
    message_type: "message_type",
    intensity: "intensity",
    chance_in_vehicle: "chance_in_vehicle",
    chance_inside_vehicle: "chance_inside_vehicle",
    chance_outside_vehicle: "chance_outside_vehicle",
    environmental: "is_environmental",
    is_environmental: "is_environmental",
    immune_in_vehicle: "immune_in_vehicle",
    immune_inside_vehicle: "immune_inside_vehicle",
    immune_outside_vehicle: "immune_outside_vehicle",
    min_duration: "min_duration",
    max_duration: "max_duration",
  });
  if (out.min_duration === undefined && e.duration_min_turns !== undefined) {
    out.min_duration = turnsToDuration(e.duration_min_turns);
  }
  if (
    out.max_duration === undefined &&
    (e.duration_max_turns !== undefined || e.duration_min_turns !== undefined)
  ) {
    out.max_duration = turnsToDuration(
      e.duration_max_turns ?? e.duration_min_turns,
    );
  }
  const msg = normText(e.message);
  if (msg !== undefined) out.message = msg;
  const msgNpc = normText(e.npc_message ?? e.message_npc);
  if (msgNpc !== undefined) out.message_npc = msgNpc;
  if (isPlainObject(e.immunity)) {
    out.immunity_data = normFieldImmunity(e.immunity);
  }
  return out;
}

function normFieldLevel(l) {
  if (!isPlainObject(l)) return {};
  const out = {};
  copyMappedFields(l, out, {
    symbol: "sym",
    sym: "sym",
    color: "color",
    monster_spawn_group: "monster_spawn_group",
    move_cost: "move_cost",
    extra_radiation_min: "extra_radiation_min",
    extra_radiation_max: "extra_radiation_max",
    radiation_hurt_damage_min: "radiation_hurt_damage_min",
    radiation_hurt_damage_max: "radiation_hurt_damage_max",
    intensity_upgrade_chance: "intensity_upgrade_chance",
    upgrade_chance: "intensity_upgrade_chance",
    monster_spawn_chance: "monster_spawn_chance",
    monster_spawn_count: "monster_spawn_count",
    monster_spawn_radius: "monster_spawn_radius",
    concentration: "concentration",
    convection_temperature_mod: "convection_temperature_mod",
    convection_temperature_modifier: "convection_temperature_mod",
    scent_neutralization: "scent_neutralization",
    light_emitted: "light_emitted",
    light_override: "light_override",
    local_light_override: "light_override",
    translucency: "translucency",
    transparent: "transparent",
    dangerous: "dangerous",
    intensity_upgrade_duration: "intensity_upgrade_duration",
    light_color: "light_color",
  });
  if (
    out.intensity_upgrade_duration === undefined &&
    l.upgrade_duration_turns !== undefined
  ) {
    out.intensity_upgrade_duration = turnsToDuration(l.upgrade_duration_turns);
  }
  const name = normText(l.name);
  if (name !== undefined) out.name = name;
  const radMsg = normText(l.radiation_hurt_message);
  if (radMsg !== undefined) out.radiation_hurt_message = radMsg;
  if (Array.isArray(l.effects)) {
    out.effects = l.effects.map(normFieldEffect).filter(Boolean);
  }
  return out;
}

function normalizeFieldType(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "field_type", __filename: formatFilename(rec) };
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    looks_like: "looks_like",
    phase: "phase",
    description_affix: "description_affix",
    wandering_field: "wandering_field",
    legacy_enum_id: "legacy_enum_id",
    decay_amount_factor: "decay_amount_factor",
    percent_spread: "percent_spread",
    apply_slime_factor: "apply_slime_factor",
    priority: "priority",
    splattering: "is_splattering",
    dirty_transparency_cache: "dirty_transparency_cache",
    has_fire: "has_fire",
    has_acid: "has_acid",
    has_elec: "has_elec",
    has_electricity: "has_elec",
    has_fume: "has_fume",
    moppable: "moppable",
    linear_half_life: "linear_half_life",
    indestructible: "indestructible",
    accelerated_decay: "accelerated_decay",
    display_items: "display_items",
    display_field: "display_field",
    legacy_make_rubble: "legacy_make_rubble",
    mopsafe: "mopsafe",
    decrease_intensity_on_contact: "decrease_intensity_on_contact",
    half_life: "half_life",
    underwater_age_speedup: "underwater_age_speedup",
    outdoor_age_speedup: "outdoor_age_speedup",
    gas_absorption_factor: "gas_absorption_factor",
  });
  if (out.half_life === undefined && opts.half_life_turns !== undefined) {
    out.half_life = turnsToDuration(opts.half_life_turns);
  }
  if (
    out.underwater_age_speedup === undefined &&
    opts.underwater_age_speedup_turns !== undefined
  ) {
    out.underwater_age_speedup = turnsToDuration(
      opts.underwater_age_speedup_turns,
    );
  }
  if (
    out.outdoor_age_speedup === undefined &&
    opts.outdoor_age_speedup_turns !== undefined
  ) {
    out.outdoor_age_speedup = turnsToDuration(opts.outdoor_age_speedup_turns);
  }
  if (
    out.gas_absorption_factor === undefined &&
    opts.gas_absorption_turns !== undefined
  ) {
    out.gas_absorption_factor = turnsToDuration(opts.gas_absorption_turns);
  }

  const immune = Array.isArray(opts.immune_monsters)
    ? [...opts.immune_monsters]
    : [];
  const blocked = Array.isArray(opts.blocked_monsters)
    ? [...opts.blocked_monsters]
    : [];
  const levels = Array.isArray(opts.levels)
    ? opts.levels.map(normFieldLevel)
    : [];

  for (const call of rec.calls ?? []) {
    const [method, arg1, arg2] = call;
    if (method === "intensity" && isPlainObject(arg1)) {
      levels.push(normFieldLevel(arg1));
    } else if (
      method === "effect" &&
      typeof arg1 === "number" &&
      isPlainObject(arg2)
    ) {
      const target = levels[arg1 - 1];
      if (target) {
        if (!target.effects) target.effects = [];
        const eff = normFieldEffect(arg2);
        if (eff) target.effects.push(eff);
      }
    } else if (method === "immune_monster" && typeof arg1 === "string") {
      if (!immune.includes(arg1)) immune.push(arg1);
    } else if (method === "block_monster" && typeof arg1 === "string") {
      if (!blocked.includes(arg1)) blocked.push(arg1);
    }
  }

  if (levels.length > 0) out.intensity_levels = levels;
  if (immune.length > 0) out.immune_mtypes = immune;
  if (blocked.length > 0) out.block_mtypes = blocked;

  if (isPlainObject(opts.immunity)) {
    out.immunity_data = normFieldImmunity(opts.immunity);
  }
  if (isPlainObject(opts.complaint)) {
    const c = {};
    copyMappedFields(opts.complaint, c, {
      issue: "issue",
      chance: "chance",
      duration: "duration",
    });
    const sp = normText(opts.complaint.speech);
    if (sp !== undefined) c.speech = sp;
    out.npc_complain = c;
  }
  if (isPlainObject(opts.fire_reaction)) {
    const fr = {};
    copyMappedFields(opts.fire_reaction, fr, {
      degrade_at: "degrade_at",
      clear_at: "clear_at",
      interval: "interval",
    });
    out.fire_reaction = fr;
  }
  if (isPlainObject(opts.bash)) {
    const b = normTileBashFields(opts.bash);
    const msg = normText(opts.bash.success_message);
    if (msg !== undefined) b.msg_success = msg;
    out.bash = b;
  }
  return out;
}

function normalizeTerrainTransform(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "ter_furn_transform",
    id: opts.id,
    __filename: formatFilename(rec),
  };
  for (const call of rec.calls ?? []) {
    const [method, arg] = call;
    if (
      !["terrain", "furniture", "field", "trap"].includes(method) ||
      !isPlainObject(arg)
    ) {
      continue;
    }
    const rule = {};
    if (Array.isArray(arg.results)) {
      if (arg.results.length === 1) {
        const r0 = arg.results[0];
        if (typeof r0 === "string") {
          rule.result = r0;
        } else if (Array.isArray(r0) && r0[1] === 1) {
          rule.result = [r0[0]];
        } else {
          rule.result = arg.results;
        }
      } else {
        rule.result = arg.results;
      }
    }
    if (Array.isArray(arg.inputs) && arg.inputs.length > 0) {
      rule[`valid_${method}`] = [...arg.inputs];
    }
    if (Array.isArray(arg.flags) && arg.flags.length > 0) {
      rule.valid_flags = [...arg.flags];
    }
    const msg = normText(arg.message);
    if (msg !== undefined) rule.message = msg;
    if (arg.message_good !== undefined) rule.message_good = arg.message_good;
    if (!out[method]) out[method] = [];
    out[method].push(rule);
  }
  return out;
}

function normalizeAsciiArt(rec) {
  const opts = rec.opts ?? {};
  return {
    type: "ascii_art",
    id: opts.id,
    picture: Array.isArray(opts.lines)
      ? [...opts.lines]
      : Array.isArray(opts.picture)
        ? [...opts.picture]
        : [],
    __filename: formatFilename(rec),
  };
}

function normalizeRotatableSymbol(rec) {
  const opts = rec.opts ?? {};
  return {
    type: "rotatable_symbol",
    tuple: Array.isArray(opts.symbols)
      ? [...opts.symbols]
      : Array.isArray(opts.tuple)
        ? [...opts.tuple]
        : [],
    __filename: formatFilename(rec),
  };
}

function normalizeEmission(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "emit",
    id: opts.id,
    field: opts.field,
    __filename: formatFilename(rec),
  };
  copyMappedFields(opts, out, {
    intensity: "intensity",
    quantity: "qty",
    qty: "qty",
    chance: "chance",
  });
  return out;
}

// ---------------------------------------------------------------------------
// 2. Vehicles & Vehicle Parts
// ---------------------------------------------------------------------------

function normSpawnEntry(entry) {
  if (typeof entry === "string") return entry;
  if (!isPlainObject(entry)) return undefined;
  const out = {};
  copyMappedFields(entry, out, {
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

function normVpartReq(req) {
  if (!isObjOrEmptyTable(req)) return undefined;
  const src = asObj(req);
  const out = {};
  if (src.duration !== undefined) out.time = src.duration;
  else if (src.time !== undefined) out.time = src.time;
  else if (typeof src.time_minutes === "number" && src.time_minutes >= 0) {
    out.time = `${src.time_minutes} m`;
  }

  const usingSrc = src.using_requirements ?? src.using;
  if (typeof usingSrc === "string") {
    out.using = usingSrc;
  } else if (Array.isArray(usingSrc) && usingSrc.length > 0) {
    out.using = usingSrc.map((u) =>
      Array.isArray(u) ? u : [u.id, u.multiplier ?? 1],
    );
  } else if (typeof src.id === "string" && src.id !== "") {
    out.using = [[src.id, src.multiplier ?? 1]];
  }

  if (Array.isArray(src.skills) && src.skills.length > 0) {
    out.skills = src.skills;
  } else if (isPlainObject(src.skills)) {
    out.skills = Object.entries(src.skills).map(([sk, lvl]) => [sk, lvl]);
  }
  if (Array.isArray(src.qualities) && src.qualities.length > 0) {
    out.qualities = src.qualities;
  }
  if (Array.isArray(src.components) && src.components.length > 0) {
    out.components = src.components;
  }
  return out;
}

function normVpartVariant(v, requireSymbols = true) {
  if (!isPlainObject(v)) return undefined;
  const out = {};
  if (v.id !== undefined) out.id = v.id;
  if (v.label !== undefined) out.label = v.label;
  const sym = v.symbols;
  const brk = v.broken_symbols ?? v.symbols_broken;
  if (sym !== undefined || requireSymbols) out.symbols = sym ?? "?";
  if (brk !== undefined || requireSymbols) {
    out.symbols_broken = brk ?? sym ?? "?";
  }
  return out;
}

function normalizeVehiclePart(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "vehicle_part", __filename: formatFilename(rec) };
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    item: "item",
    location: "location",
    remove_as: "remove_as",
    color: "color",
    broken_color: "broken_color",
    looks_like: "looks_like",
    fuel_type: "fuel_type",
    default_ammo: "default_ammo",
    default_tint_color: "default_tint_color",
    size: "size",
    folded_volume: "folded_volume",
    cargo_passable_size: "cargo_passable_size",
    cargo_weight_modifier: "cargo_weight_modifier",
    cargo_spoil_multiplier: "cargo_spoil_multiplier",
    folding_time: "folding_time",
    unfolding_time: "unfolding_time",
    energy_consumption: "energy_consumption",
    power: "power",
    epower: "epower",
    durability: "durability",
    damage_modifier: "damage_modifier",
    bonus: "bonus",
    comfort: "comfort",
    backfire_frequency: "backfire_freq",
    backfire_freq: "backfire_freq",
    noise_factor: "noise_factor",
    m2c: "m2c",
    muscle_power_factor: "muscle_power_factor",
    contact_area: "contact_area",
    propeller_diameter: "propeller_diameter",
    rotor_diameter: "rotor_diameter",
    ladder_length: "length",
    balloon_height: "height",
    backfire_threshold: "backfire_threshold",
    damaged_power_factor: "damaged_power_factor",
    rolling_resistance: "rolling_resistance",
    wheel_offroad_rating: "wheel_offroad_rating",
    wheel_type: "wheel_type",
    floor_bedding_warmth: "floor_bedding_warmth",
    floor_bedding_warmth_celsius: "floor_bedding_warmth",
    bonus_fire_warmth_feet: "bonus_fire_warmth_feet",
    bonus_fire_warmth_feet_celsius: "bonus_fire_warmth_feet",
    light_color: "light_color",
    categories: "categories",
    flags: "flags",
    emissions: "emissions",
    exhaust: "exhaust",
    engine_exclusions: "exclusions",
    exclusions: "exclusions",
    fuel_options: "fuel_options",
    folding_tools: "folding_tools",
    unfolding_tools: "unfolding_tools",
    allowed_tools: "allowed_tools",
    toolkit_allowed_tools: "allowed_tools",
    extend: "extend",
    delete: "delete",
    proportional: "proportional",
    damage_reduction: "damage_reduction",
    // Powertrain fields
    hardness: "hardness",
    max_flight_altitude_m: "max_flight_altitude_m",
    displacement_ml: "displacement_ml",
    rated_rpm: "rated_rpm",
    idle_rpm: "idle_rpm",
    redline_rpm: "redline_rpm",
    continuous_rpm: "continuous_rpm",
    peak_torque_nm: "peak_torque_nm",
    peak_torque_rpm: "peak_torque_rpm",
    altitude_compensation_m: "altitude_compensation_m",
    fuel_model_turbine: "fuel_model_turbine",
    sub_size: "sub_size",
    typical_fuel_economy: "typical_fuel_economy",
    typical_acceleration: "typical_acceleration",
    transmission: "transmission",
    tire: "tire",
    shell: "shell",
    symbol: "symbol",
    standard_symbols: "standard_symbols",
    symbols: "symbols",
  });

  if (out.size === undefined && opts.size_ml !== undefined) {
    out.size = mlToVolume(opts.size_ml);
  }
  if (out.folded_volume === undefined && opts.folded_volume_ml !== undefined) {
    out.folded_volume = mlToVolume(opts.folded_volume_ml);
  }
  if (out.power === undefined && opts.power_watts !== undefined) {
    out.power = `${opts.power_watts} W`;
  }
  if (out.epower === undefined && opts.epower_watts !== undefined) {
    out.epower = `${opts.epower_watts} W`;
  }
  if (
    out.energy_consumption === undefined &&
    opts.energy_consumption_watts !== undefined
  ) {
    out.energy_consumption = `${opts.energy_consumption_watts} W`;
  }
  if (
    out.folding_time === undefined &&
    opts.folding_time_seconds !== undefined
  ) {
    out.folding_time = `${opts.folding_time_seconds} s`;
  }
  if (
    out.unfolding_time === undefined &&
    opts.unfolding_time_seconds !== undefined
  ) {
    out.unfolding_time = `${opts.unfolding_time_seconds} s`;
  }

  const name = normText(opts.name);
  if (name !== undefined) out.name = name;
  const desc = normText(opts.description);
  if (desc !== undefined) out.description = desc;

  // Builder `patch` table
  if (isPlainObject(opts.patch)) {
    const ext = isPlainObject(out.extend) ? { ...out.extend } : {};
    const del = isPlainObject(out.delete) ? { ...out.delete } : {};
    for (const field of ["categories", "flags", "emissions", "exhaust"]) {
      if (Array.isArray(opts.patch[`extend_${field}`])) {
        ext[field] = [...opts.patch[`extend_${field}`]];
      }
      if (Array.isArray(opts.patch[`delete_${field}`])) {
        del[field] = [...opts.patch[`delete_${field}`]];
      }
    }
    if (Object.keys(ext).length > 0) out.extend = ext;
    if (Object.keys(del).length > 0) out.delete = del;
  }

  // Builder `wheel` sub-object
  if (isPlainObject(opts.wheel)) {
    const w = opts.wheel;
    if (w.rolling_resistance !== undefined) {
      out.rolling_resistance = w.rolling_resistance;
    }
    if (w.contact_area !== undefined) out.contact_area = w.contact_area;
    if (w.offroad_rating !== undefined) {
      out.wheel_offroad_rating = w.offroad_rating;
    }
    if (isPlainObject(w.tire)) out.tire = w.tire;
    if (isPlainObject(w.terrain_modifiers)) {
      out.wheel_terrain_modifiers = w.terrain_modifiers;
    }
  }

  if (Array.isArray(opts.wheel_terrain_modifiers)) {
    const wtm = {};
    for (const m of opts.wheel_terrain_modifiers) {
      if (isPlainObject(m) && typeof m.flag === "string") {
        wtm[m.flag] = [m.move_override, m.move_penalty];
      }
    }
    out.wheel_terrain_modifiers = wtm;
  } else if (isPlainObject(opts.wheel_terrain_modifiers)) {
    out.wheel_terrain_modifiers = opts.wheel_terrain_modifiers;
  }

  if (Array.isArray(opts.variants)) {
    out.variants = opts.variants
      .map((v) => normVpartVariant(v, true))
      .filter(Boolean);
  }
  if (Array.isArray(opts.variant_bases)) {
    out.variants_bases = opts.variant_bases
      .map((v) => normVpartVariant(v, false))
      .filter(Boolean);
  }

  if (Array.isArray(opts.qualities)) {
    out.qualities = opts.qualities;
  } else if (isPlainObject(opts.qualities)) {
    out.qualities = Object.entries(opts.qualities).map(([id, lvl]) => [
      id,
      lvl,
    ]);
  }

  if (Array.isArray(opts.pseudo_tools)) {
    out.pseudo_tools = opts.pseudo_tools.map((t) => {
      const pt = { id: t.id };
      if (t.hotkey !== undefined && t.hotkey !== "") pt.hotkey = t.hotkey;
      return pt;
    });
  }

  // Requirements (static `requirements` object or builder top-level `install`/`removal`/`repair`)
  const hasReqsTable = isPlainObject(opts.requirements);
  const reqSrc = hasReqsTable ? opts.requirements : opts;
  const reqs = {};
  for (const op of ["install", "removal", "repair"]) {
    if (
      isPlainObject(reqSrc[op]) ||
      (hasReqsTable && isEmptyLuaTable(reqSrc[op]))
    ) {
      const r = normVpartReq(reqSrc[op]);
      if (r !== undefined) reqs[op] = r;
    }
  }
  if (Object.keys(reqs).length > 0) out.requirements = reqs;

  if (isPlainObject(opts.control)) {
    const c = opts.control;
    const cr = {};
    for (const kind of ["air", "land"]) {
      if (isPlainObject(c[kind])) {
        const sub = {};
        if (Array.isArray(c[kind].proficiencies)) {
          sub.proficiencies = c[kind].proficiencies;
        }
        if (Array.isArray(c[kind].skills)) sub.skills = c[kind].skills;
        cr[kind] = sub;
      } else {
        const profs = c[`${kind}_proficiencies`];
        const sks = c[`${kind}_skills`];
        if (profs || sks) {
          const sub = {};
          if (Array.isArray(profs)) sub.proficiencies = profs;
          if (isPlainObject(sks)) {
            sub.skills = Object.entries(sks).map(([k, v]) => [k, v]);
          }
          cr[kind] = sub;
        }
      }
    }
    if (Object.keys(cr).length > 0) out.control_requirements = cr;
  }

  if (isPlainObject(opts.workbench)) {
    out.workbench = normTileWorkbench(opts.workbench);
  }

  const ttSrc = opts.transform_terrain ?? opts.terrain_transform;
  if (isPlainObject(ttSrc)) {
    const tt = {};
    copyMappedFields(ttSrc, tt, {
      pre_flags: "pre_flags",
      post_terrain: "post_terrain",
      post_furniture: "post_furniture",
      post_field: "post_field",
    });
    out.transform_terrain = tt;
  }

  if (typeof opts.breaks_into === "string" && opts.breaks_into !== "") {
    out.breaks_into = opts.breaks_into;
  } else if (Array.isArray(opts.breaks_into)) {
    out.breaks_into = opts.breaks_into.map(normSpawnEntry).filter(Boolean);
  }

  return out;
}

function normalizeVehicle(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "vehicle", __filename: formatFilename(rec) };
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    color_palette: "color_palette",
    blueprint: "blueprint",
    grid_scale: "grid_scale",
    curb_mass: "curb_mass",
    drive_layout: "drive_layout",
    engine_orientation: "engine_orientation",
    gear_selector: "gear_selector",
    front_tire: "front_tire",
    rear_tire: "rear_tire",
    replace_parts: "replace_parts",
  });
  const name = normText(opts.name);
  if (name !== undefined) out.name = name;

  if (Array.isArray(opts.mounts)) {
    out.parts = opts.mounts.map((m) => {
      const mount = {};
      copyMappedFields(m, mount, { x: "x", y: "y", z: "z" });
      mount.parts = (m.parts ?? []).map((p) => {
        if (typeof p === "string") return p;
        const pl = { part: p.part };
        copyMappedFields(p, pl, {
          direction: "direction",
          ammo_chance: "ammo",
          ammo: "ammo",
          fuel: "fuel",
          ammo_types: "ammo_types",
          tools: "tools",
          ammo_quantity: "ammo_qty",
          ammo_qty: "ammo_qty",
        });
        return pl;
      });
      return mount;
    });
  }

  if (Array.isArray(opts.item_spawns)) {
    out.items = opts.item_spawns.map((sp) => {
      const item = {};
      copyMappedFields(sp, item, {
        x: "x",
        y: "y",
        z: "z",
        chance: "chance",
        magazine_chance: "magazine",
        magazine: "magazine",
        ammo_chance: "ammo",
        ammo: "ammo",
        item_groups: "item_groups",
      });
      if (typeof sp.items === "string") {
        item.items = sp.items;
      } else if (Array.isArray(sp.items)) {
        item.items = sp.items.map((v) => (typeof v === "string" ? v : v.id));
      }
      return item;
    });
  }

  if (Array.isArray(opts.zones)) {
    out.zones = opts.zones.map((z) => {
      const zn = { type: z.type };
      copyMappedFields(z, zn, {
        x: "x",
        y: "y",
        z: "z",
        name: "name",
        filter: "filter",
      });
      return zn;
    });
  }

  return out;
}

function normalizeVehicleGroup(rec) {
  const opts = rec.opts ?? {};
  return {
    type: "vehicle_group",
    id: opts.id,
    vehicles: (opts.vehicles ?? []).map((v) =>
      Array.isArray(v) ? v : [v.id, v.weight],
    ),
    __filename: formatFilename(rec),
  };
}

// ---------------------------------------------------------------------------
// 3. Mapgen, Palettes, Overmap Terrains & Overmap Specials
// ---------------------------------------------------------------------------

function normMapgenWeight(w) {
  if (typeof w === "number") return w;
  if (isPlainObject(w)) {
    if (typeof w.global === "string") {
      const out = { global_val: w.global };
      if (w.fallback !== undefined) out.default = w.fallback;
      return out;
    }
    return w;
  }
  return undefined;
}

function normMapgenValue(val) {
  if (val == null || typeof val === "string") return val;
  if (!isPlainObject(val)) return val;
  if (val.parameter !== undefined) {
    const out = { param: val.parameter };
    if (val.fallback !== undefined) out.fallback = val.fallback;
    return out;
  }
  if (Array.isArray(val.weighted)) {
    return {
      distribution: normMapgenWeightedChoices(val.weighted, false),
    };
  }
  if (val.select !== undefined) {
    return {
      switch: normMapgenValue(val.select),
      cases: { ...(val.cases ?? {}) },
    };
  }
  return val;
}

function normMapgenWeightedChoices(choices, allowExpr = true) {
  if (!Array.isArray(choices)) return [];
  return choices.map((entry) => {
    if (isPlainObject(entry) && entry.id !== undefined) {
      const id = allowExpr ? normMapgenValue(entry.id) : entry.id;
      return [id, normMapgenWeight(entry.weight)];
    }
    if (Array.isArray(entry)) {
      return [
        allowExpr ? normMapgenValue(entry[0]) : entry[0],
        normMapgenWeight(entry[1]),
      ];
    }
    return allowExpr ? normMapgenValue(entry) : entry;
  });
}

function normGlyphAlternatives(val) {
  if (typeof val === "string") return val;
  if (isPlainObject(val)) return normMapgenValue(val);
  if (!Array.isArray(val)) return val;
  return val.map((choice) => {
    if (typeof choice === "string") return choice;
    if (Array.isArray(choice)) {
      return [normMapgenValue(choice[0]), choice[1]];
    }
    if (isPlainObject(choice)) {
      const id = choice.id;
      if (choice.copies !== undefined || typeof id !== "string") {
        return [normMapgenValue(id), choice.copies ?? 1];
      }
      return normMapgenValue(id);
    }
    return choice;
  });
}

function normPlacementItem(opts, out) {
  if (opts.id !== undefined) out.item = normMapgenValue(opts.id);
  else if (opts.item !== undefined) out.item = normMapgenValue(opts.item);
  copyMappedFields(opts, out, {
    chance: "chance",
    amount: "amount",
    variant: "variant",
    faction: "faction",
    flags: "custom-flags",
    "custom-flags": "custom-flags",
  });
}

function normPlacementItemGroupEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => {
    if (!isPlainObject(e)) return e;
    const out = {};
    if (e.item !== undefined) out.item = e.item;
    else if (e.group !== undefined) out.group = e.group;
    else if (Array.isArray(e.collection)) {
      out.collection = normPlacementItemGroupEntries(e.collection);
    } else if (Array.isArray(e.distribution)) {
      out.distribution = normPlacementItemGroupEntries(e.distribution);
    }
    copyMappedFields(e, out, {
      variant: "variant",
      probability: "prob",
      prob: "prob",
      count: "count",
      charges: "charges",
      damage: "damage",
    });
    return out;
  });
}

function normPlacementItemGroup(opts, out) {
  const grp = opts.group ?? opts.item;
  if (typeof grp === "string") {
    out.item = grp;
  } else if (isPlainObject(grp)) {
    const ig = {};
    const sub = grp.kind ?? grp.subtype;
    if (sub !== undefined) ig.subtype = sub;
    if (Array.isArray(grp.entries)) {
      ig.entries = normPlacementItemGroupEntries(grp.entries);
    }
    out.item = ig;
  } else if (Array.isArray(grp)) {
    out.item = normPlacementItemGroupEntries(grp);
  }
  copyMappedFields(opts, out, {
    chance: "chance",
    faction: "faction",
  });
}

function normPlacementLoot(opts, out) {
  copyMappedFields(opts, out, {
    id: "item",
    item: "item",
    group: "group",
    variant: "variant",
    chance: "chance",
    ammo: "ammo",
    magazine: "magazine",
  });
}

function normPlacementMonsterGroup(opts, out) {
  if (opts.group !== undefined) out.monster = normMapgenValue(opts.group);
  else if (opts.monster !== undefined) {
    out.monster = normMapgenValue(opts.monster);
  }
  copyMappedFields(opts, out, {
    chance: "chance",
    density: "density",
  });
}

function normPlacementMonster(opts, out) {
  if (opts.id !== undefined) out.monster = normMapgenValue(opts.id);
  else if (opts.group !== undefined) out.group = normMapgenValue(opts.group);
  else if (Array.isArray(opts.choices)) {
    out.monster = normMapgenWeightedChoices(opts.choices, true);
  }
  copyMappedFields(opts, out, {
    chance: "chance",
    pack_size: "pack_size",
    one_or_none: "one_or_none",
    friendly: "friendly",
    target: "target",
    use_pack_size: "use_pack_size",
    random_name: "random_name",
  });
  const name = normText(opts.name);
  if (name !== undefined) out.name = name;
  if (Array.isArray(opts.ammunition) || Array.isArray(opts.patrol)) {
    const sd = {};
    if (Array.isArray(opts.ammunition)) {
      sd.ammo = opts.ammunition.map((a) => {
        const ae = { ammo_id: a.id ?? a.ammo_id };
        const q = a.quantity ?? a.qty;
        if (q !== undefined) ae.qty = q;
        return ae;
      });
    }
    if (Array.isArray(opts.patrol)) {
      sd.patrol = opts.patrol.map((pt) => {
        const p = {};
        if (pt.x !== undefined) p.x = pt.x;
        if (pt.y !== undefined) p.y = pt.y;
        return p;
      });
    }
    out.spawn_data = sd;
  }
}

function normPlacementVehicle(opts, out) {
  out.vehicle = opts.id ?? opts.vehicle;
  copyMappedFields(opts, out, {
    chance: "chance",
    fuel: "fuel",
    status: "status",
    faction: "faction",
    rotation: "rotation",
  });
}

function normPlacementField(opts, out) {
  out.field = opts.id ?? opts.field;
  copyMappedFields(opts, out, {
    intensity: "intensity",
    age_turns: "age",
    age: "age",
    chance: "chance",
    remove: "remove",
  });
}

function normPlacementNpc(opts, out) {
  out.class = opts.id ?? opts.class;
  copyMappedFields(opts, out, {
    target: "target",
    unique_id: "unique_id",
    traits: "add_trait",
    add_trait: "add_trait",
  });
}

function normPlacementSign(opts, out) {
  const txt = normText(opts.text ?? opts.signage);
  if (txt !== undefined) out.signage = txt;
  copyMappedFields(opts, out, {
    snippet: "snippet",
    furniture: "furniture",
  });
}

function normPlacementGraffiti(opts, out) {
  const txt = normText(opts.text);
  if (txt !== undefined) out.text = txt;
  if (opts.snippet !== undefined) out.snippet = opts.snippet;
}

function normPlacementZone(opts, out) {
  out.type = opts.id ?? opts.type;
  copyMappedFields(opts, out, {
    faction: "faction",
    name: "name",
    filter: "filter",
  });
}

function normPlacementToilet(opts, out) {
  const amt = opts.water_charges ?? opts.amount;
  if (amt !== undefined) out.amount = amt;
}

function normPlacementComputer(opts, out) {
  const name = normText(opts.name);
  if (name !== undefined) out.name = name;
  const denied = normText(opts.access_denied);
  if (denied !== undefined) out.access_denied = denied;
  copyMappedFields(opts, out, {
    security: "security",
    mission_target: "target",
    target: "target",
    chat_topics: "chat_topics",
  });
  if (Array.isArray(opts.menu)) {
    out.options = opts.menu.map((ch) => {
      const o = {};
      const lbl = normText(ch.label ?? ch.name);
      if (lbl !== undefined) o.name = lbl;
      if (ch.action !== undefined) o.action = ch.action;
      if (ch.security !== undefined) o.security = ch.security;
      return o;
    });
  }
  if (Array.isArray(opts.failures)) {
    out.failures = opts.failures.map((f) =>
      typeof f === "string" ? { action: f } : f,
    );
  }
}

function normPlacementVendingMachine(opts, out) {
  copyMappedFields(opts, out, {
    group: "item_group",
    item_group: "item_group",
    reinforced: "reinforced",
    lootable: "lootable",
    powered: "powered",
    networked: "networked",
  });
}

function normPlacementLiquid(opts, out) {
  out.liquid = opts.id ?? opts.liquid;
  copyMappedFields(opts, out, {
    amount: "amount",
    one_in: "chance",
    chance: "chance",
  });
}

function normPlacementFuelPump(opts, out) {
  copyMappedFields(opts, out, {
    amount: "amount",
    fuel: "fuel",
  });
}

function normPlacementCorpse(opts, out) {
  copyMappedFields(opts, out, {
    group: "group",
    age_days: "age",
    age: "age",
  });
}

function normPlacementRubble(opts, out) {
  copyMappedFields(opts, out, {
    furniture: "rubble_type",
    rubble_type: "rubble_type",
    floor: "floor_type",
    floor_type: "floor_type",
    with_debris: "items",
    overwrite: "overwrite",
  });
}

function buildStaticPlacement(opts, writer, positioned) {
  const out = {};
  if (positioned) {
    copyMappedFields(opts, out, { x: "x", y: "y", z: "z" });
  }
  const rep = opts.repetitions ?? opts.repeat;
  if (rep !== undefined) out.repeat = rep;
  writer(opts, out);
  return out;
}

function normPlacementSealedItem(opts, out) {
  out.furniture = opts.furniture;
  copyMappedFields(opts, out, {
    regional_crop: "regional_crop",
    chance: "chance",
  });
  if (isPlainObject(opts.item)) {
    out.item = buildStaticPlacement(opts.item, normPlacementItem, false);
  }
  const grp = opts.item_group ?? opts.items;
  if (isPlainObject(grp)) {
    out.items = buildStaticPlacement(grp, normPlacementItemGroup, false);
  }
}

function normGlyphPlacement(placements, writer) {
  if (isEmptyLuaTable(placements)) {
    return buildStaticPlacement({}, writer, false);
  }
  if (Array.isArray(placements)) {
    return placements.map((p) => buildStaticPlacement(asObj(p), writer, false));
  }
  if (isPlainObject(placements)) {
    return buildStaticPlacement(placements, writer, false);
  }
  return undefined;
}

function normGlyphPlacementsMap(glyphs, writer) {
  const out = {};
  for (const glyph of Object.keys(glyphs).sort()) {
    const res = normGlyphPlacement(glyphs[glyph], writer);
    if (res !== undefined) out[glyph] = res;
  }
  return out;
}

const MAPGEN_PLACEMENT_SPECS = [
  ["item_placements", "place_item", "item_spawns", "item", normPlacementItem],
  [
    "item_group_placements",
    "place_items",
    "item_groups",
    "items",
    normPlacementItemGroup,
  ],
  ["loot_placements", "place_loot", null, null, normPlacementLoot],
  [
    "monster_placements",
    "place_monster",
    "monster_glyphs",
    "monster",
    normPlacementMonster,
  ],
  [
    "monster_group_placements",
    "place_monsters",
    "monster_group_glyphs",
    "monsters",
    normPlacementMonsterGroup,
  ],
  [
    "vehicle_placements",
    "place_vehicles",
    "vehicle_glyphs",
    "vehicles",
    normPlacementVehicle,
  ],
  [
    "field_placements",
    "place_fields",
    "field_glyphs",
    "fields",
    normPlacementField,
  ],
  ["npc_placements", "place_npcs", "npc_glyphs", "npcs", normPlacementNpc],
  ["sign_placements", "place_signs", "sign_glyphs", "signs", normPlacementSign],
  [
    "graffiti_placements",
    "place_graffiti",
    "graffiti_glyphs",
    "graffiti",
    normPlacementGraffiti,
  ],
  ["zone_placements", "place_zones", "zone_glyphs", "zones", normPlacementZone],
  ["toilet_placements", "place_toilets", null, null, normPlacementToilet],
  [
    "computer_placements",
    "place_computers",
    "computer_glyphs",
    "computers",
    normPlacementComputer,
  ],
  [
    "vending_placements",
    "place_vendingmachines",
    "vending_glyphs",
    "vendingmachines",
    normPlacementVendingMachine,
  ],
  [
    "liquid_placements",
    "place_liquids",
    "liquid_glyphs",
    "liquids",
    normPlacementLiquid,
  ],
  [
    "fuel_pump_placements",
    "place_gaspumps",
    "fuel_pump_glyphs",
    "gaspumps",
    normPlacementFuelPump,
  ],
  [null, null, "sealed_item_glyphs", "sealed_item", normPlacementSealedItem],
  [
    "corpse_placements",
    "place_corpses",
    "corpse_glyphs",
    "corpses",
    normPlacementCorpse,
  ],
  [
    "rubble_placements",
    "place_rubble",
    "rubble_glyphs",
    "rubble",
    normPlacementRubble,
  ],
  [
    "transform_placements",
    "place_ter_furn_transforms",
    "transform_glyphs",
    "ter_furn_transforms",
    (opts, out) => {
      out.transform = normMapgenValue(opts.id ?? opts.transform);
    },
  ],
  [
    "vehicle_removals",
    "remove_vehicles",
    null,
    null,
    (opts, out) => {
      if (Array.isArray(opts.prototypes)) out.vehicles = [...opts.prototypes];
    },
  ],
  [
    "npc_removals",
    "remove_npcs",
    null,
    null,
    (opts, out) => {
      copyMappedFields(opts, out, { id: "class", unique_id: "unique_id" });
    },
  ],
  ["clear_areas", "place_remove_all", "clear_glyphs", "remove_all", () => {}],
  [
    "position_markers",
    "place_variables",
    null,
    null,
    (opts, out) => {
      if (opts.name !== undefined) out.name = opts.name;
    },
  ],
  [
    "faction_areas",
    "faction_owner",
    null,
    null,
    (opts, out) => {
      if (opts.id !== undefined) out.id = opts.id;
    },
  ],
  [
    "terrain_placements",
    "place_terrain",
    null,
    null,
    (opts, out) => {
      out.ter = normMapgenValue(opts.id ?? opts.ter);
    },
  ],
  [
    "furniture_placements",
    "place_furniture",
    null,
    null,
    (opts, out) => {
      out.furn = opts.id ?? opts.furn;
    },
  ],
  [
    "trap_placements",
    "place_traps",
    null,
    null,
    (opts, out) => {
      out.trap = opts.id ?? opts.trap;
    },
  ],
];

const PARAM_VALUE_TYPES = {
  palette: "palette_id",
  terrain: "ter_str_id",
  furniture: "furn_str_id",
  string: "string",
  nested_mapgen: "nested_mapgen_id",
  monster_group: "mongroup_id",
  boolean: "bool",
};

const PARAM_SCOPES = {
  overmap_special: "overmap_special",
  map_stack: "omt_stack",
  map_tile: "omt",
  nested: "nest",
};

function normTerrainMatchers(matches) {
  if (!Array.isArray(matches)) return matches;
  return matches.map((m) => {
    if (typeof m === "string") return m;
    const out = { om_terrain: m.terrain ?? m.om_terrain };
    if (typeof m.match === "string") {
      out.om_terrain_match_type = m.match.toUpperCase();
    } else if (typeof m.om_terrain_match_type === "string") {
      out.om_terrain_match_type = m.om_terrain_match_type;
    }
    return out;
  });
}

function normNestedPlacement(p) {
  const out = {};
  if (p.id !== undefined) {
    out.chunks = [normMapgenValue(p.id)];
  } else if (Array.isArray(p.choices)) {
    out.chunks = normMapgenWeightedChoices(p.choices, true);
  }
  if (Array.isArray(p.otherwise)) {
    out.else_chunks = normMapgenWeightedChoices(p.otherwise, true);
  }
  copyMappedFields(p, out, {
    x: "x",
    y: "y",
    z: "z",
    repetitions: "repeat",
    repeat: "repeat",
    levels: "check_z",
  });
  if (isPlainObject(p.neighbors)) {
    const nb = {};
    for (const [dir, matches] of Object.entries(p.neighbors)) {
      nb[dir] =
        typeof matches === "string" ? matches : normTerrainMatchers(matches);
    }
    out.neighbors = nb;
  }
  for (const [luaField, jsonField] of [
    ["joins", "joins"],
    ["required_flags", "flags"],
    ["any_flags", "flags_any"],
  ]) {
    if (isPlainObject(p[luaField])) {
      out[jsonField] = { ...p[luaField] };
    }
  }
  if (Array.isArray(p.predecessors)) {
    out.predecessors = normTerrainMatchers(p.predecessors);
  }
  return out;
}

const TILE_EDIT_ACTIONS = {
  terrain: "terrain",
  furniture: "furniture",
  trap: "trap",
  remove_trap: "trap_remove",
  remove_creatures: "creature_remove",
  kill_creatures: "creature_kill",
  remove_items: "item_remove",
  remove_fields: "field_remove",
  radiation: "radiation",
  bash: "bash",
  burn: "burn",
  remember_position: "variable",
};

function normTileEdits(edits) {
  return edits.map((ed) => {
    const shapeKey = ed.shape === "rectangle" ? "square" : ed.shape;
    const out = {
      [shapeKey]: TILE_EDIT_ACTIONS[ed.operation] ?? ed.operation,
    };
    copyMappedFields(ed, out, {
      x: "x",
      y: "y",
      z: "z",
    });
    if (ed.shape !== "point") {
      if (ed.end_x !== undefined) out.x2 = ed.end_x;
      if (ed.end_y !== undefined) out.y2 = ed.end_y;
    }
    copyMappedFields(ed, out, {
      id: "id",
      amount: "amount",
      repetitions: "repeat",
      repeat: "repeat",
      one_in: "chance",
      chance: "chance",
    });
    return out;
  });
}

function applyMapgenPaletteFields(layout, dst, includePositions) {
  if (!isPlainObject(layout)) return dst;

  if (isPlainObject(layout.parameters)) {
    const params = {};
    for (const [name, p] of Object.entries(layout.parameters)) {
      const po = {
        type: PARAM_VALUE_TYPES[p.value_type] ?? p.value_type ?? p.type,
      };
      if (p.scope !== undefined) {
        po.scope = PARAM_SCOPES[p.scope] ?? p.scope;
      }
      if (p.default !== undefined) po.default = normMapgenValue(p.default);
      params[name] = po;
    }
    dst.parameters = params;
  }

  if (Array.isArray(layout.palettes)) {
    dst.palettes = layout.palettes.map(normMapgenValue);
  }

  for (const field of ["terrain", "furniture", "traps"]) {
    if (isPlainObject(layout[field])) {
      const map = {};
      for (const [glyph, val] of Object.entries(layout[field])) {
        map[glyph] = normGlyphAlternatives(val);
      }
      dst[field] = map;
    } else if (isEmptyLuaTable(layout[field])) {
      dst[field] = {};
    }
  }

  if (isPlainObject(layout.glyph_mappings)) {
    const mapping = {};
    for (const glyph of Object.keys(layout.glyph_mappings).sort()) {
      const m = layout.glyph_mappings[glyph];
      if (!isPlainObject(m)) continue;
      const gm = {};
      for (const f of ["terrain", "furniture", "traps"]) {
        if (m[f] !== undefined) gm[f] = normGlyphAlternatives(m[f]);
      }
      for (const [lf, jf, writer] of [
        ["item_spawns", "item", normPlacementItem],
        ["item_groups", "items", normPlacementItemGroup],
        ["liquids", "liquids", normPlacementLiquid],
        ["fields", "fields", normPlacementField],
        ["npcs", "npcs", normPlacementNpc],
        ["toilets", "toilets", normPlacementToilet],
      ]) {
        if (m[lf] !== undefined) {
          const res = normGlyphPlacement(m[lf], writer);
          if (res !== undefined) gm[jf] = res;
        }
      }
      mapping[glyph] = gm;
    }
    dst.mapping = mapping;
  }

  for (const [posField, nativePos, glyphField, nativeGlyph, writer] of MAPGEN_PLACEMENT_SPECS) {
    if (includePositions && posField && Array.isArray(layout[posField])) {
      dst[nativePos] = layout[posField].map((p) =>
        buildStaticPlacement(asObj(p), writer, true),
      );
    }
    if (glyphField && isPlainObject(layout[glyphField])) {
      dst[nativeGlyph] = normGlyphPlacementsMap(layout[glyphField], writer);
    } else if (glyphField && isEmptyLuaTable(layout[glyphField])) {
      dst[nativeGlyph] = {};
    }
  }

  if (isPlainObject(layout.nested_glyphs)) {
    const nested = {};
    for (const [glyph, val] of Object.entries(layout.nested_glyphs)) {
      if (Array.isArray(val)) {
        nested[glyph] = val.map(normNestedPlacement);
      } else if (isPlainObject(val)) {
        nested[glyph] = normNestedPlacement(val);
      }
    }
    dst.nested = nested;
  }

  if (layout.toilets !== undefined) {
    if (Array.isArray(layout.toilets)) {
      const t = {};
      for (const glyph of layout.toilets) t[glyph] = {};
      dst.toilets = t;
    } else if (isPlainObject(layout.toilets)) {
      dst.toilets = normGlyphPlacementsMap(layout.toilets, normPlacementToilet);
    }
  }

  return dst;
}

function normMapgenLayout(layout) {
  const obj = {};
  if (!isPlainObject(layout)) return obj;

  if (layout.fill_terrain !== undefined) {
    obj.fill_ter = normMapgenValue(layout.fill_terrain);
  }
  if (Array.isArray(layout.rows)) {
    obj.rows = [...layout.rows];
  }
  if (isPlainObject(layout.size)) {
    obj.mapgensize = [layout.size.width, layout.size.height];
  } else if (Array.isArray(layout.size) && layout.size.length === 2) {
    obj.mapgensize = [...layout.size];
  }

  if (Array.isArray(layout.flags) || layout.erase_before_terrain) {
    const flags = Array.isArray(layout.flags) ? [...layout.flags] : [];
    if (
      layout.erase_before_terrain &&
      !flags.includes("ERASE_ALL_BEFORE_PLACING_TERRAIN")
    ) {
      flags.push("ERASE_ALL_BEFORE_PLACING_TERRAIN");
    }
    obj.flags = flags;
  }

  copyMappedFields(layout, obj, {
    rotation: "rotation",
    predecessor_mapgen: "predecessor_mapgen",
    fallback_predecessor_mapgen: "fallback_predecessor_mapgen",
  });

  applyMapgenPaletteFields(layout, obj, true);

  if (Array.isArray(layout.tile_edits)) {
    obj.set = normTileEdits(layout.tile_edits);
  }
  if (Array.isArray(layout.nested)) {
    obj.place_nested = layout.nested.map(normNestedPlacement);
  }
  return obj;
}

function normalizeMapgen(rec) {
  if (rec.op === "add_nested_mapgen") {
    const opts = isPlainObject(rec.opts)
      ? rec.opts
      : isPlainObject(rec.extra?.[0])
        ? rec.extra[0]
        : {};
    const out = {
      type: "mapgen",
      nested_mapgen_id: opts.id,
      __filename: formatFilename(rec),
    };
    if (opts.weight !== undefined) out.weight = normMapgenWeight(opts.weight);
    const obj = {};
    if (typeof opts.size === "number") {
      obj.mapgensize = [opts.size, opts.size];
    } else if (Array.isArray(opts.size) && opts.size.length === 2) {
      obj.mapgensize = [...opts.size];
    }
    out.object = obj;
    return out;
  }

  if (rec.op === "add_update_mapgen") {
    const opts = isPlainObject(rec.opts)
      ? rec.opts
      : isPlainObject(rec.extra?.[0])
        ? rec.extra[0]
        : {};
    return {
      type: "mapgen",
      update_mapgen_id: opts.id,
      object: {},
      __filename: formatFilename(rec),
    };
  }

  const opts = rec.opts ?? {};
  const out = { type: "mapgen", __filename: formatFilename(rec) };
  if (opts.kind === "overmap") out.om_terrain = opts.id;
  else if (opts.kind === "nested") out.nested_mapgen_id = opts.id;
  else if (opts.kind === "update") out.update_mapgen_id = opts.id;
  else if (opts.om_terrain !== undefined) out.om_terrain = opts.om_terrain;

  if (opts.weight !== undefined) {
    out.weight = normMapgenWeight(opts.weight);
  }
  out.object = normMapgenLayout(opts.layout ?? {});
  return out;
}

function normalizeMapgenPalette(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "palette",
    id: opts.id,
    __filename: formatFilename(rec),
  };
  if (opts.extend !== undefined) out.extending = opts.extend;
  applyMapgenPaletteFields(opts.layout ?? {}, out, false);
  return out;
}

function normOvermapMapgens(variants) {
  if (!Array.isArray(variants)) return undefined;
  return variants.map((m) => {
    const entry = {};
    if (m.weight !== undefined) entry.weight = m.weight;
    if (m.builtin !== undefined) {
      entry.builtin = m.builtin;
    } else {
      entry.object = normMapgenLayout(m.layout ?? {});
    }
    return entry;
  });
}

function normalizeOvermapTerrain(rec) {
  const opts = rec.opts ?? {};
  const isPatch = rec.op === "patch_overmap_terrain";
  const out = { type: "overmap_terrain", __filename: formatFilename(rec) };

  if (typeof opts.abstract === "string") {
    out.abstract = opts.abstract;
  } else if (isPatch) {
    out.id = opts.ids ?? opts.id;
  } else {
    applyCommonInheritance(opts, out);
  }
  const cf = opts.copy_from ?? opts["copy-from"];
  if (cf !== undefined) out["copy-from"] = cf;

  const name = normText(opts.name);
  if (name !== undefined) out.name = name;

  copyMappedFields(opts, out, {
    symbol: "sym",
    sym: "sym",
    color: "color",
    see_cost: "see_cost",
    vision_levels: "vision_levels",
    uniform_terrain: "uniform_terrain",
    extras: "extras",
    travel_cost: "travel_cost_type",
    travel_cost_type: "travel_cost_type",
    land_use_code: "land_use_code",
    connect_group: "connect_group",
    looks_like: "looks_like",
    monster_density: "mondensity",
    mondensity: "mondensity",
    flags: "flags",
    post_process_generators: "post_process_generators",
    extend: "extend",
    delete: "delete",
  });

  if (isPlainObject(opts.spawns)) {
    const sp = {};
    copyMappedFields(opts.spawns, sp, {
      group: "group",
      population: "population",
      chance: "chance",
    });
    out.spawns = sp;
  }

  if (Array.isArray(opts.mapgen)) {
    out.mapgen = normOvermapMapgens(opts.mapgen);
  }

  if (isPlainObject(opts.directional_mapgen)) {
    for (const [shape, jsonKey] of [
      ["straight", "mapgen_straight"],
      ["curved", "mapgen_curved"],
      ["end_cap", "mapgen_end"],
      ["tee", "mapgen_tee"],
      ["four_way", "mapgen_four_way"],
    ]) {
      if (Array.isArray(opts.directional_mapgen[shape])) {
        out[jsonKey] = normOvermapMapgens(opts.directional_mapgen[shape]);
      }
    }
  }

  return out;
}

function normOvermapConnection(conn) {
  const out = {};
  copyMappedFields(conn, out, {
    point: "point",
    from: "from",
    terrain: "terrain",
    connection: "connection",
    existing: "existing",
  });
  return out;
}

function applyFixedOvermapLayout(opts, out) {
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    locations: "locations",
    flags: "flags",
    rotate: "rotate",
    city_sizes: "city_sizes",
  });
  if (Array.isArray(opts.tiles)) {
    out.overmaps = opts.tiles.map((t) => {
      const tile = {};
      copyMappedFields(t, tile, {
        point: "point",
        terrain: "overmap",
        overmap: "overmap",
        camp: "camp",
        camp_name: "camp_name",
        locations: "locations",
        flags: "flags",
      });
      return tile;
    });
  }
  if (Array.isArray(opts.connections)) {
    out.connections = opts.connections.map(normOvermapConnection);
  }
  if (isPlainObject(opts.spawns)) {
    const sp = {};
    copyMappedFields(opts.spawns, sp, {
      group: "group",
      population: "population",
      radius: "radius",
    });
    out.spawns = sp;
  }
}

function normalizeFixedOvermapSpecial(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "overmap_special", __filename: formatFilename(rec) };
  applyFixedOvermapLayout(opts, out);
  copyMappedFields(opts, out, {
    occurrences: "occurrences",
    city_distance: "city_distance",
    priority: "priority",
  });
  return out;
}

function normalizeCityBuilding(rec) {
  const opts = rec.opts ?? {};
  const out = { type: "city_building", __filename: formatFilename(rec) };
  applyFixedOvermapLayout(opts, out);
  return out;
}

function normalizeMutableOvermapSpecial(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "overmap_special",
    subtype: "mutable",
    __filename: formatFilename(rec),
  };
  applyCommonInheritance(opts, out);
  copyMappedFields(opts, out, {
    root: "root",
    locations: "locations",
    flags: "flags",
    occurrences: "occurrences",
    city_sizes: "city_sizes",
    city_distance: "city_distance",
    priority: "priority",
  });

  if (isPlainObject(opts.spawns)) {
    const sp = {};
    copyMappedFields(opts.spawns, sp, {
      group: "group",
      population: "population",
      radius: "radius",
    });
    out.spawns = sp;
  }

  if (Array.isArray(opts.check_for_locations)) {
    out.check_for_locations = opts.check_for_locations.map((c) =>
      Array.isArray(c) ? c : [c.point, c.locations],
    );
  }

  if (Array.isArray(opts.check_for_locations_area)) {
    out.check_for_locations_area = opts.check_for_locations_area.map((a) => ({
      from: a.from,
      to: a.to,
      type: a.locations ?? a.type,
    }));
  }

  if (Array.isArray(opts.joins)) {
    out.joins = opts.joins.map((j) => {
      if (typeof j === "string") return j;
      const jo = { id: j.id };
      if (j.opposite !== undefined) jo.opposite = j.opposite;
      if (j.into_locations !== undefined) jo.into_locations = j.into_locations;
      return jo;
    });
  }

  if (isPlainObject(opts.overmaps)) {
    const oms = {};
    for (const key of Object.keys(opts.overmaps).sort()) {
      const tile = opts.overmaps[key];
      if (!isPlainObject(tile)) continue;
      const to = {};
      copyMappedFields(tile, to, {
        overmap: "overmap",
        camp: "camp",
        camp_name: "camp_name",
        locations: "locations",
      });
      for (const dir of ["north", "south", "east", "west", "above", "below"]) {
        if (tile[dir] !== undefined) {
          if (typeof tile[dir] === "string") {
            to[dir] = tile[dir];
          } else if (isPlainObject(tile[dir])) {
            const dj = { id: tile[dir].id };
            if (tile[dir].type !== undefined) dj.type = tile[dir].type;
            if (tile[dir].alternatives !== undefined) {
              dj.alternatives = tile[dir].alternatives;
            }
            to[dir] = dj;
          }
        }
      }
      if (isPlainObject(tile.connections)) {
        const conns = {};
        for (const cdir of Object.keys(tile.connections).sort()) {
          conns[cdir] = normOvermapConnection(tile.connections[cdir]);
        }
        to.connections = conns;
      }
      oms[key] = to;
    }
    out.overmaps = oms;
  }

  if (Array.isArray(opts.phases)) {
    out.phases = opts.phases.map((phase) =>
      (phase ?? []).map((rule) => {
        const ro = {};
        copyMappedFields(rule, ro, {
          name: "name",
          overmap: "overmap",
          weight: "weight",
        });
        if (Array.isArray(rule.chunk)) {
          ro.chunk = rule.chunk.map((piece) => {
            const po = { overmap: piece.overmap, pos: piece.pos };
            if (piece.rot !== undefined) po.rot = piece.rot;
            return po;
          });
        }
        if (rule.max !== undefined) ro.max = rule.max;
        return ro;
      }),
    );
  }

  return out;
}

function normalizeOvermapLocation(rec) {
  const opts = rec.opts ?? {};
  const out = {
    type: "overmap_location",
    id: opts.id,
    __filename: formatFilename(rec),
  };
  const terrains = Array.isArray(opts.terrains) ? [...opts.terrains] : [];
  const flags = Array.isArray(opts.flags) ? [...opts.flags] : [];
  for (const call of rec.calls ?? []) {
    if (call[0] === "terrain" && typeof call[1] === "string") {
      terrains.push(call[1]);
    } else if (call[0] === "terrain_flag" && typeof call[1] === "string") {
      flags.push(call[1]);
    }
  }
  if (terrains.length > 0) out.terrains = terrains;
  if (flags.length > 0) out.flags = flags;
  return out;
}

// ---------------------------------------------------------------------------
// Main Dispatch
// ---------------------------------------------------------------------------

export function normalizeDomainRecord(rec) {
  if (!rec || typeof rec !== "object") return null;

  const { op, kind } = rec;
  let result = null;

  if (op === "define_terrain") {
    result = normalizeTerrain(rec);
  } else if (op === "define_furniture" || kind === "Furniture") {
    result = normalizeFurniture(rec);
  } else if (op === "define_trap" || kind === "Trap" || kind === "upsert_trap") {
    result = normalizeTrap(rec);
  } else if (op === "define_field_type" || kind === "FieldType") {
    result = normalizeFieldType(rec);
  } else if (
    kind === "TerrainTransform" ||
    kind === "upsert_terrain_transform"
  ) {
    result = normalizeTerrainTransform(rec);
  } else if (op === "define_ascii_art") {
    result = normalizeAsciiArt(rec);
  } else if (kind === "RotatableSymbol") {
    result = normalizeRotatableSymbol(rec);
  } else if (kind === "Emission") {
    result = normalizeEmission(rec);
  } else if (op === "define_vehicle_part" || kind === "VehiclePart") {
    result = normalizeVehiclePart(rec);
  } else if (op === "define_vehicle") {
    result = normalizeVehicle(rec);
  } else if (op === "define_vehicle_group") {
    result = normalizeVehicleGroup(rec);
  } else if (
    op === "define_mapgen" ||
    op === "add_nested_mapgen" ||
    op === "add_update_mapgen"
  ) {
    result = normalizeMapgen(rec);
  } else if (op === "define_mapgen_palette") {
    result = normalizeMapgenPalette(rec);
  } else if (
    op === "define_overmap_terrain" ||
    op === "patch_overmap_terrain"
  ) {
    result = normalizeOvermapTerrain(rec);
  } else if (op === "define_fixed_overmap_special") {
    result = normalizeFixedOvermapSpecial(rec);
  } else if (op === "define_mutable_overmap_special") {
    result = normalizeMutableOvermapSpecial(rec);
  } else if (op === "define_city_building") {
    result = normalizeCityBuilding(rec);
  } else if (kind === "OvermapLocation") {
    result = normalizeOvermapLocation(rec);
  } else {
    return null;
  }

  return deepSanitize(result);
}

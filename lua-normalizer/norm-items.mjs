import {
  isPlainObject,
  normText,
  formatFilename,
  copyMappedFields,
  movesToDuration,
  turnsToDuration,
  gramsToMass,
  milligramsToMass,
  microgramsToMass,
  mlToVolume,
  mmToLength,
  millijoulesToEnergy,
  applyCommonInheritance,
} from "./helpers.mjs";

const BREATHABILITY_BY_ENUM = [
  "IMPERMEABLE",
  "POOR",
  "AVERAGE",
  "GOOD",
  "MOISTURE_WICKING",
  "SECOND_SKIN",
];

const CONDITIONAL_NAME_TYPE_MAP = {
  flag: "FLAG",
  vitamin: "VITAMIN",
  component: "COMPONENT_ID",
  component_substring: "COMPONENT_ID_SUBSTRING",
  variable: "VAR",
  snippet: "SNIPPET_ID",
};

const STATIC_ITEM_SLOTS = [
  ["tool", "TOOL"],
  ["armor", "ARMOR"],
  ["pet_armor", "PET_ARMOR"],
  ["pet_equipment", "PET_EQUIPMENT"],
  ["engine", "ENGINE"],
  ["brewing", "BREWABLE"],
  ["composting", "COMPOSTABLE"],
  ["seed", "SEED"],
  ["milling", "MILLING"],
  ["comestible", "COMESTIBLE"],
  ["bionic", "BIONIC_ITEM"],
  ["wheel", "WHEEL"],
  ["ammunition", "AMMO"],
  ["magazine", "MAGAZINE"],
  ["gun", "GUN"],
  ["gunmod", "GUNMOD"],
  ["toolmod", "TOOLMOD"],
  ["artifact", "ARTIFACT"],
  ["book", "BOOK"],
];

const STATIC_ITEM_SLOT_MAP = new Map(STATIC_ITEM_SLOTS);

/**
 * Unwrap object-valued `ctxt: { context: "..." }` inside `{ __t: ... }` markers
 * before delegating to `normText`.
 */
function cleanTextMarker(val) {
  if (
    isPlainObject(val) &&
    typeof val.__t === "string" &&
    isPlainObject(val.ctxt) &&
    typeof val.ctxt.context === "string"
  ) {
    return { ...val, ctxt: val.ctxt.context };
  }
  return val;
}

function text(val, options) {
  return normText(cleanTextMarker(val), options);
}

/**
 * Extract a plain string where CCB-GUIDE's TypeScript schema requires `string`
 * rather than a `Translation` object (e.g. `JsonFlag.info`, `GunSlot.skill`,
 * firing mode labels, skill/target IDs).
 */
function plainStr(val) {
  if (val == null) return undefined;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (isPlainObject(val)) {
    if (typeof val.str === "string") return val.str;
    if (typeof val.str_sp === "string") return val.str_sp;
  }
  return undefined;
}

/**
 * Convert sparse Lua call tables (`{ "1": "on_use", "2": ..., "5": ... }`) or
 * dense call arrays (`["on_use", ...]`) into standard JS arrays.
 */
function unpackCalls(calls) {
  if (!Array.isArray(calls)) return [];
  const out = [];
  for (const c of calls) {
    if (Array.isArray(c)) {
      out.push(c);
    } else if (isPlainObject(c)) {
      let maxIdx = 0;
      for (const k of Object.keys(c)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && idx > maxIdx) maxIdx = idx;
      }
      if (maxIdx > 0) {
        const row = new Array(maxIdx);
        for (let i = 1; i <= maxIdx; i++) {
          row[i - 1] = c[String(i)];
        }
        out.push(row);
      }
    }
  }
  return out;
}

/**
 * Unwrap nested `{ __builder, opts, calls }` or string-arg `edit_*("id")` shapes.
 */
function extractOptsAndCalls(rec) {
  let rawOpts = rec.opts;
  let rawCalls = Array.isArray(rec.calls) ? rec.calls : [];
  if (isPlainObject(rawOpts) && typeof rawOpts.__builder === "string") {
    const innerCalls = Array.isArray(rawOpts.calls) ? rawOpts.calls : [];
    rawCalls = [...innerCalls, ...rawCalls];
    rawOpts = rawOpts.opts;
  }
  if (typeof rawOpts === "string") {
    rawOpts = { id: rawOpts };
  } else if (!isPlainObject(rawOpts)) {
    rawOpts = {};
  }
  return { opts: rawOpts, calls: unpackCalls(rawCalls) };
}

function centsToMoney(cents) {
  if (typeof cents === "string") return cents;
  if (typeof cents !== "number") return undefined;
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  if (abs === 0) return "0 cent";
  const usd = Math.trunc(abs / 100);
  const rem = abs % 100;
  if (usd > 0 && rem === 0) {
    if (usd >= 1000 && usd % 1000 === 0) {
      return `${sign}${usd / 1000} kUSD`;
    }
    return `${sign}${usd} USD`;
  }
  if (usd > 0) {
    return `${sign}${usd} USD ${rem} cent`;
  }
  return `${sign}${rem} cent`;
}

function turnsToHumanDuration(turns, zeroUnit = "s") {
  if (typeof turns === "string") return turns;
  if (typeof turns !== "number") return undefined;
  if (turns === 0) return `0 ${zeroUnit}`;
  if (turns % 86400 === 0) return `${turns / 86400} d`;
  if (turns % 3600 === 0) return `${turns / 3600} h`;
  if (turns % 60 === 0) return `${turns / 60} m`;
  return turnsToDuration(turns);
}

function milliwattsToPower(mw) {
  if (typeof mw === "string") return mw;
  if (typeof mw !== "number") return undefined;
  if (mw !== 0 && mw % 1_000_000 === 0) return `${mw / 1_000_000} kW`;
  if (mw !== 0 && mw % 1_000 === 0) return `${mw / 1_000} W`;
  return `${mw} mW`;
}

function kbToMemory(kb) {
  if (typeof kb === "string") return kb;
  if (typeof kb !== "number") return undefined;
  if (kb !== 0 && kb % 1_000_000_000 === 0) return `${kb / 1_000_000_000} TB`;
  if (kb !== 0 && kb % 1_000_000 === 0) return `${kb / 1_000_000} GB`;
  if (kb !== 0 && kb % 1_000 === 0) return `${kb / 1_000} MB`;
  return `${kb} kB`;
}

function isNonEmptyArray(v) {
  return Array.isArray(v) && v.length > 0;
}

function isEmptyLuaTable(v) {
  return Array.isArray(v) && v.length === 0;
}

function isTableLike(v) {
  return isPlainObject(v) || isEmptyLuaTable(v);
}

/**
 * Normalize a Lua dictionary table into a plain JS object. Empty Lua tables
 * `{}` are serialized as `[]` by `lua-extractor.lua`, so convert `[]` -> `{}`.
 */
function asKeyedObject(v) {
  if (isPlainObject(v)) return { ...v };
  if (isEmptyLuaTable(v)) return {};
  return undefined;
}

function pushSubtype(subtypes, st) {
  if (!subtypes.includes(st)) subtypes.push(st);
}

/**
 * Recursive final sanitizer ensuring zero `{ __t }` markers or `"__lua_fn__"`
 * strings remain anywhere in the returned JSON object(s).
 */
function deepFinalize(val) {
  if (val === "__lua_fn__") return "";
  if (Array.isArray(val)) {
    return val.map(deepFinalize);
  }
  if (isPlainObject(val)) {
    if (typeof val.__t === "string") {
      return text(val) ?? "";
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      if (v === "__lua_fn__") continue;
      out[k] = deepFinalize(v);
    }
    return out;
  }
  return val;
}

// ============================================================================
// 1. ITEM (`op === "define_item"` AND `kind in ("Item", "upsert_item", "edit_item")`)
// ============================================================================

function normStaticMaterials(values, isArmor = false) {
  if (!Array.isArray(values)) return undefined;
  return values.map((entry) => {
    if (typeof entry === "string") return entry;
    if (!isPlainObject(entry)) return String(entry);
    const mat = { type: entry.id ?? entry.type };
    if (isArmor) {
      if (entry.thickness !== undefined) mat.thickness = entry.thickness;
      if (entry.coverage !== undefined) mat.covered_by_mat = entry.coverage;
      if (entry.ignore_sheet_thickness !== undefined) {
        mat.ignore_sheet_thickness = entry.ignore_sheet_thickness;
      }
    } else if (entry.portions !== undefined) {
      mat.portion = entry.portions;
    } else if (entry.portion !== undefined) {
      mat.portion = entry.portion;
    }
    return mat;
  });
}

function normStaticDamageUnit(unit) {
  if (!isPlainObject(unit)) return unit;
  const out = { damage_type: unit.type ?? unit.damage_type };
  copyMappedFields(unit, out, {
    amount: "amount",
    penetration: "armor_penetration",
    armor_penetration: "armor_penetration",
    damage_multiplier: "damage_multiplier",
    armor_multiplier: "armor_multiplier",
    constant_damage_multiplier: "constant_damage_multiplier",
    constant_armor_multiplier: "constant_armor_multiplier",
  });
  if (Array.isArray(unit.barrels)) {
    out.barrels = unit.barrels.map((b) => ({
      barrel_length: b.length ?? b.barrel_length,
      amount: b.amount,
    }));
  }
  return out;
}

function normStaticDamage(damage) {
  if (!damage) return undefined;
  if (isPlainObject(damage) && (damage.type || damage.damage_type)) {
    return normStaticDamageUnit(damage);
  }
  if (Array.isArray(damage)) {
    return damage.map(normStaticDamageUnit);
  }
  return undefined;
}

function normStaticQualities(qualities) {
  if (!Array.isArray(qualities)) return undefined;
  return qualities.map((q) => {
    if (Array.isArray(q)) return q;
    if (q.speed !== undefined && q.speed !== 1) {
      return { id: q.id, level: q.level, speed: q.speed };
    }
    return [q.id, q.level];
  });
}

function normStaticVitamins(nutrients) {
  if (!Array.isArray(nutrients)) return undefined;
  return nutrients.map((n) => {
    if (Array.isArray(n)) return n;
    return [n.id, n.amount];
  });
}

function normStaticRotSpawn(spawn) {
  if (!isPlainObject(spawn)) return undefined;
  const out = {};
  copyMappedFields(spawn, out, {
    monster: "monster",
    group: "group",
    chance: "chance",
    amount: "amount",
  });
  return out;
}

function normStaticContamination(entries) {
  if (!Array.isArray(entries)) return undefined;
  return entries.map((e) => ({
    disease: e.disease,
    probability: e.probability,
  }));
}

function normStaticVariants(variants) {
  if (!Array.isArray(variants)) return undefined;
  return variants.map((v) => {
    const out = { id: v.id };
    if (v.name !== undefined) out.name = text(v.name, { allowPlural: true });
    if (v.description !== undefined) out.description = text(v.description);
    copyMappedFields(v, out, {
      symbol: "symbol",
      color: "color",
      ascii_picture: "ascii_picture",
      append: "append",
      expand_snippets: "expand_snippets",
      weight: "weight",
    });
    return out;
  });
}

function normStaticCountedIds(entries) {
  if (!Array.isArray(entries)) return undefined;
  return entries.map((e) =>
    Array.isArray(e) ? [plainStr(e[0]), e[1]] : [plainStr(e.id), e.count],
  );
}

function normStaticPockets(pockets) {
  if (!Array.isArray(pockets)) return undefined;
  return pockets.map((p) => {
    const out = {};
    copyMappedFields(p, out, {
      kind: "pocket_type",
      id: "id",
      capacity: "max_contains_volume",
      mass_limit: "max_contains_weight",
      max_item_length: "max_item_length",
      min_item_length: "min_item_length",
      min_item_volume: "min_item_volume",
      max_item_volume: "max_item_volume",
      magazine_well: "magazine_well",
      default_magazine: "default_magazine",
      memory_capacity: "ememory_max",
      moves: "moves",
      ripoff: "ripoff",
      extra_encumbrance: "extra_encumbrance",
      volume_encumbrance: "volume_encumber_modifier",
      weight_multiplier: "weight_multiplier",
      volume_multiplier: "volume_multiplier",
      spoil_multiplier: "spoil_multiplier",
      holster: "holster",
      ablative: "ablative",
      transparent: "transparent",
      rigid: "rigid",
      watertight: "watertight",
      airtight: "airtight",
      inherits_flags: "inherits_flags",
      fire_protection: "fire_protection",
      open_container: "open_container",
      forbidden: "forbidden",
      allowed_flags: "flag_restriction",
      allowed_items: "item_restriction",
      allowed_materials: "material_restriction",
      allowed_speedloaders: "allowed_speedloaders",
    });
    if (p.name !== undefined) out.name = text(p.name);
    if (p.description !== undefined) out.description = text(p.description);
    if (isPlainObject(p.activity_noise)) {
      out.activity_noise = {};
      copyMappedFields(p.activity_noise, out.activity_noise, {
        volume: "volume",
        chance: "chance",
      });
    }
    if (isPlainObject(p.sealed_data)) {
      out.sealed_data = {};
      copyMappedFields(p.sealed_data, out.sealed_data, {
        spoil_multiplier: "spoil_multiplier",
      });
    }
    if (isTableLike(p.ammunition)) {
      out.ammo_restriction = asKeyedObject(p.ammunition);
    }
    return out;
  });
}

function normStaticGunModes(modes) {
  if (!Array.isArray(modes)) return undefined;
  return modes.map((m) => {
    if (Array.isArray(m)) return m;
    const row = [];
    if (m.id === undefined) {
      row.push("brust-rpm", String(m.rpm), m.quantity);
    } else {
      row.push(
        m.id,
        plainStr(m.label) ?? "",
        m.rpm !== undefined ? String(m.rpm) : m.quantity,
      );
    }
    if (Array.isArray(m.flags)) row.push(m.flags);
    return row;
  });
}

function normStaticTransformation(src, dst = {}) {
  if (!isPlainObject(src)) return dst;
  copyMappedFields(src, dst, {
    target: "target",
    target_group: "target_group",
    variant_kind: "variant_type",
    variant: "variant_type",
    container: "container",
    target_ammo: "target_ammo",
    ammo_type: "target_ammo",
    target_charges: "target_charges",
    charges: "target_charges",
    sealed: "sealed",
    target_timer: "target_timer",
    random_charges: "rand_target_charges",
  });
  if (src.timer_turns !== undefined && dst.target_timer === undefined) {
    dst.target_timer = turnsToHumanDuration(src.timer_turns);
  }
  return dst;
}

function normStaticBlast(blast) {
  if (!isPlainObject(blast)) return undefined;
  const out = { power: blast.power };
  copyMappedFields(blast, out, {
    distance_factor: "distance_factor",
    max_noise: "max_noise",
    fire: "fire",
    light_effect: "light_effect",
  });
  if (typeof blast.shrapnel === "number") {
    out.shrapnel = blast.shrapnel;
  } else if (isPlainObject(blast.shrapnel)) {
    out.shrapnel = { casing_mass: blast.shrapnel.casing_mass };
    copyMappedFields(blast.shrapnel, out.shrapnel, {
      fragment_mass: "fragment_mass",
      recovery: "recovery",
      drop: "drop",
    });
  }
  return out;
}

function normStaticActionEffects(effects) {
  if (!Array.isArray(effects)) return undefined;
  return effects.map((e) => {
    const out = { id: e.id };
    copyMappedFields(e, out, {
      duration: "duration",
      bodypart: "bp",
      bp: "bp",
      permanent: "permanent",
      intensity: "intensity",
    });
    return out;
  });
}

function normStaticNativeAction(action) {
  if (typeof action === "string") return action;
  if (!isPlainObject(action)) return undefined;
  const kind = action.kind ?? action.type;
  if (kind === "native") {
    return action.ammo_scale !== undefined
      ? [action.id, action.ammo_scale]
      : action.id;
  }
  const out = { type: kind };
  if (action.ammo_scale !== undefined) out.ammo_scale = action.ammo_scale;
  if (kind === "transform" || kind === "delayed_transform") {
    normStaticTransformation(action, out);
    copyMappedFields(action, out, {
      sound_volume: "sound_volume",
      moves: "moves",
      chance: "chance",
      need_fire: "need_fire",
      need_charges: "need_charges",
      set_timer: "set_timer",
      need_worn: "need_worn",
      need_wielding: "need_wielding",
      need_empty: "need_empty",
    });
    if (isTableLike(action.qualities)) {
      out.qualities_needed = asKeyedObject(action.qualities);
    }
    if (action.message !== undefined) out.msg = text(action.message);
    if (action.menu_text !== undefined) out.menu_text = text(action.menu_text);
    if (action.damage_failure !== undefined) {
      out.damage_failure_msg = text(action.damage_failure);
    }
    if (action.need_charges_message !== undefined) {
      out.need_charges_msg = text(action.need_charges_message);
    }
    if (action.need_fire_message !== undefined) {
      out.need_fire_msg = text(action.need_fire_message);
    }
    if (kind === "delayed_transform") {
      if (action.age !== undefined) out.transform_age = action.age;
      if (action.not_ready_message !== undefined) {
        out.not_ready_msg = text(action.not_ready_message);
      }
    }
  } else if (kind === "consume_drug") {
    if (action.message !== undefined) {
      out.activation_message = text(action.message);
    }
    copyMappedFields(action, out, {
      moves: "moves",
      used_up_item: "used_up_item",
    });
    for (const kf of [
      "charges_needed",
      "tools_needed",
      "fields_produced",
      "stat_adjustments",
    ]) {
      if (action[kf] !== undefined && action[kf] !== null) {
        out[kf] = asKeyedObject(action[kf]);
      }
    }
    if (Array.isArray(action.vitamins)) {
      out.vitamins = action.vitamins.map((v) =>
        v.maximum !== undefined
          ? [v.id, v.minimum, v.maximum]
          : [v.id, v.minimum],
      );
    }
    if (Array.isArray(action.effects)) {
      out.effects = normStaticActionEffects(action.effects);
    }
  } else if (kind === "heal") {
    if (action.moves !== undefined) out.move_cost = action.moves;
    copyMappedFields(action, out, {
      bleed: "bleed",
      limb_power: "limb_power",
      head_power: "head_power",
      torso_power: "torso_power",
      limb_scaling: "limb_scaling",
      head_scaling: "head_scaling",
      torso_scaling: "torso_scaling",
      bandages_power: "bandages_power",
      bandages_scaling: "bandages_scaling",
      disinfectant_power: "disinfectant_power",
      disinfectant_scaling: "disinfectant_scaling",
      bite: "bite",
      infect: "infect",
    });
    if (Array.isArray(action.effects)) {
      out.effects = normStaticActionEffects(action.effects);
    }
    if (typeof action.byproduct === "string") {
      out.used_up_item = action.byproduct;
    } else if (isPlainObject(action.byproduct)) {
      out.used_up_item = { id: action.byproduct.id };
      copyMappedFields(action.byproduct, out.used_up_item, {
        quantity: "quantity",
        charges: "charges",
        flags: "flags",
      });
    }
  } else if (kind === "explosion") {
    if (isPlainObject(action.blast)) {
      out.explosion = normStaticBlast(action.blast);
    }
    copyMappedFields(action, out, {
      ammo_effects: "effects",
      draw_radius: "draw_explosion_radius",
      field_radius: "fields_radius",
      field_minimum: "fields_min_intensity",
      field_maximum: "fields_max_intensity",
      emp_radius: "emp_blast_radius",
      scrambler_radius: "scrambler_blast_radius",
      draw_color: "draw_explosion_color",
      field: "fields_type",
      flash: "do_flashbang",
      flash_immune: "flashbang_player_immune",
    });
  } else if (kind === "musical_instrument") {
    copyMappedFields(action, out, {
      volume: "volume",
      fun: "fun",
      fun_bonus: "fun_bonus",
      speed_penalty: "speed_penalty",
      description_interval: "description_frequency",
    });
    if (Array.isArray(action.player_messages)) {
      out.player_descriptions = action.player_messages.map((m) => text(m));
    }
    if (Array.isArray(action.npc_messages)) {
      out.npc_descriptions = action.npc_messages.map((m) => text(m));
    }
  } else if (kind === "manualnoise") {
    copyMappedFields(action, out, {
      volume: "noise",
      moves: "moves",
      sound_id: "noise_id",
      sound_variant: "noise_variant",
    });
    if (action.message !== undefined) out.use_message = text(action.message);
    if (action.sound_message !== undefined) {
      out.noise_message = text(action.sound_message);
    }
  } else if (kind === "repair_item") {
    copyMappedFields(action, out, {
      id: "item_action_type",
      skill: "skill",
      tool_quality: "tool_quality",
      move_cost: "move_cost",
      trains_skill_to: "trains_skill_to",
      cost_scaling: "cost_scaling",
      materials: "materials",
    });
  } else if (kind === "place_monster") {
    copyMappedFields(action, out, {
      monster: "monster_id",
      difficulty: "difficulty",
      moves: "moves",
      need_charges: "need_charges",
      place_randomly: "place_randomly",
      is_pet: "is_pet",
      skills: "skills",
    });
    if (action.friendly_message !== undefined) {
      out.friendly_msg = text(action.friendly_message);
    }
    if (action.hostile_message !== undefined) {
      out.hostile_msg = text(action.hostile_message);
    }
  } else if (kind === "firestarter") {
    copyMappedFields(action, out, {
      moves: "moves",
      slow_moves: "moves_slow",
      need_sunlight: "need_sunlight",
    });
    if (isTableLike(action.qualities)) {
      out.qualities_needed = asKeyedObject(action.qualities);
    }
  } else if (kind === "mp3") {
    copyMappedFields(action, out, {
      target: "transform",
      activate: "activate",
    });
    if (action.message !== undefined) out.message = text(action.message);
  } else if (kind === "sound") {
    copyMappedFields(action, out, {
      sound_id: "sound_id",
      sound_variant: "sound_variant",
      sound_type: "sound_type",
      volume: "sound_volume",
    });
    if (action.menu_text !== undefined) out.name = text(action.menu_text);
    if (action.message !== undefined) out.sound_message = text(action.message);
  } else if (kind === "inscribe") {
    copyMappedFields(action, out, {
      cost: "cost",
      on_items: "on_items",
      on_terrain: "on_terrain",
      material_restricted: "material_restricted",
      materials: "material_whitelist",
    });
    if (action.verb !== undefined) out.verb = text(action.verb);
    if (action.gerund !== undefined) out.gerund = text(action.gerund);
  } else if (kind === "link_up") {
    copyMappedFields(action, out, {
      charge_rate: "charge_rate",
      cable_length: "cable_length",
      move_cost: "move_cost",
      efficiency: "efficiency",
      targets: "targets",
      can_extend: "can_extend",
    });
    if (action.menu_text !== undefined) out.menu_text = text(action.menu_text);
  } else if (kind === "emit_actor") {
    copyMappedFields(action, out, {
      scale_quantity: "scale_qty",
      emissions: "emits",
    });
  } else if (kind === "holster") {
    if (action.prompt !== undefined) out.holster_prompt = text(action.prompt);
    if (action.message !== undefined) out.holster_msg = text(action.message);
  } else if (kind === "message") {
    if (action.menu_text !== undefined) out.name = text(action.menu_text);
    if (action.message !== undefined) out.message = text(action.message);
  } else if (kind === "attach_molle" || kind === "detach_molle") {
    copyMappedFields(action, out, { size: "size", moves: "moves" });
  } else if (kind === "cast_spell") {
    copyMappedFields(action, out, {
      spell: "spell_id",
      level: "level",
      no_fail: "no_fail",
      need_worn: "need_worn",
      need_wielding: "need_wielding",
      mundane: "mundane",
    });
  } else if (kind === "deploy_tent") {
    copyMappedFields(action, out, {
      radius: "radius",
      broken_type: "broken_type",
      wall: "wall",
      floor: "floor",
      floor_center: "floor_center",
      door_opened: "door_opened",
      door_closed: "door_closed",
    });
  } else if (kind === "deploy_appliance") {
    copyMappedFields(action, out, { base: "base" });
  } else if (kind === "deploy_furn") {
    copyMappedFields(action, out, { furn_type: "furn_type" });
  } else if (kind === "place_trap") {
    copyMappedFields(action, out, {
      trap: "trap",
      moves: "moves",
      practice: "practice",
    });
    if (action.done_message !== undefined) {
      out.done_message = text(action.done_message);
    }
  } else if (kind === "weigh_self") {
    copyMappedFields(action, out, { max_weight: "max_weight" });
  } else if (kind === "change_scent") {
    copyMappedFields(action, out, {
      scent_typeid: "scent_typeid",
      duration: "duration",
      moves: "moves",
      charges_to_use: "charges_to_use",
    });
    if (Array.isArray(action.effects)) {
      out.effects = normStaticActionEffects(action.effects);
    }
  } else if (kind === "fireweapon_off") {
    copyMappedFields(action, out, {
      target_id: "target_id",
      moves: "moves",
      noise: "noise",
    });
    if (action.success_message !== undefined) {
      out.success_message = text(action.success_message);
    }
  } else if (kind === "fireweapon_on") {
    copyMappedFields(action, out, { noise_chance: "noise_chance" });
    if (action.noise_message !== undefined) {
      out.noise_message = text(action.noise_message);
    }
    if (action.charges_extinguish_message !== undefined) {
      out.charges_extinguish_message = text(action.charges_extinguish_message);
    }
    if (action.water_extinguish_message !== undefined) {
      out.water_extinguish_message = text(action.water_extinguish_message);
    }
  } else if (kind === "learn_spell") {
    copyMappedFields(action, out, { spells: "spells" });
  } else if (kind === "place_npc") {
    copyMappedFields(action, out, {
      npc_class_id: "npc_class_id",
      moves: "moves",
      place_randomly: "place_randomly",
    });
    if (action.summon_msg !== undefined) {
      out.summon_msg = text(action.summon_msg);
    }
  } else if (kind === "sew_advanced") {
    copyMappedFields(action, out, {
      skill: "skill",
      materials: "materials",
      clothing_mods: "clothing_mods",
    });
  }
  return out;
}

function applyStaticItemMod(mod, out) {
  copyMappedFields(mod, out, {
    ammo_types: "ammo_modifier",
    compatible_ammo: "acceptable_ammo",
    capacity_multiplier: "capacity_multiplier",
  });
  if (Array.isArray(mod.added_pockets)) {
    out.pocket_mods = normStaticPockets(mod.added_pockets);
  }
  if (Array.isArray(mod.magazine_adapters)) {
    out.magazine_adaptor = mod.magazine_adapters.map((a) => [
      a.ammo_type,
      a.magazines,
    ]);
  }
}

function applyStaticItemSlot(slotField, slotTable, out) {
  if (!isPlainObject(slotTable)) return;
  switch (slotField) {
    case "tool": {
      copyMappedFields(slotTable, out, {
        max_charges: "max_charges",
        initial_charges: "initial_charges",
        charges_per_use: "charges_per_use",
        charge_factor: "charge_factor",
        turns_per_charge: "turns_per_charge",
        fuel_efficiency: "fuel_efficiency",
        power_draw: "power_draw",
        crafting_subtype: "sub",
        transfer_rate: "etransfer_rate",
        ammo_types: "tool_ammo",
      });
      if (slotTable.revert_message !== undefined) {
        out.revert_msg = text(slotTable.revert_message);
      }
      if (Array.isArray(slotTable.consumption_per_use)) {
        out.consumption_per_use = slotTable.consumption_per_use.map((r) => ({
          pocket: r.pocket,
          qty: r.count,
        }));
      }
      break;
    }
    case "armor": {
      copyMappedFields(slotTable, out, {
        thickness: "material_thickness",
        warmth: "warmth",
        environmental_protection: "environmental_protection",
        filtered_protection: "environmental_protection_with_filter",
        sided: "sided",
        power_armor: "power_armor",
        broken_item: "non_functional",
        covers: "covers",
        valid_mods: "valid_mods",
      });
      if (slotTable.damage_verb !== undefined) {
        out.damage_verb = text(slotTable.damage_verb);
      }
      if (Array.isArray(slotTable.portions)) {
        out.armor = slotTable.portions.map((p) => {
          const ap = {};
          copyMappedFields(p, ap, {
            covers: "covers",
            covers_except: "covers_except",
            subparts: "specifically_covers",
            subparts_except: "specifically_covers_except",
            layers: "layers",
            encumbrance_modifiers: "encumbrance_modifiers",
            coverage: "coverage",
            melee_coverage: "cover_melee",
            ranged_coverage: "cover_ranged",
            vitals_coverage: "cover_vitals",
            environmental_protection: "environmental_protection",
            filtered_protection: "environmental_protection_with_filter",
            covers_all: "covers_all",
            rigid_only: "rigid_layer_only",
            thickness: "material_thickness",
            volume_encumbrance: "volume_encumber_modifier",
            breathability: "breathability",
            encumbrance: "encumbrance",
          });
          if (Array.isArray(p.materials)) {
            ap.material = normStaticMaterials(p.materials, true);
          }
          return ap;
        });
      }
      break;
    }
    case "pet_armor": {
      copyMappedFields(slotTable, out, {
        thickness: "material_thickness",
        environmental_protection: "environmental_protection",
        protection_with_filter: "environmental_protection_with_filter",
        max_pet_volume: "max_pet_vol",
        min_pet_volume: "min_pet_vol",
        body_type: "pet_bodytype",
        power_armor: "power_armor",
      });
      break;
    }
    case "pet_equipment": {
      copyMappedFields(slotTable, out, {
        slots: "pet_slots",
        passive_effects: "pet_passive_effects",
        mount_threshold_delta: "pet_mount_threshold_delta",
        melee_hit_multiplier: "pet_melee_hit_multiplier",
        melee_damage_multiplier: "pet_melee_damage_multiplier",
        fear_multiplier: "pet_fear_multiplier",
        spook_multiplier: "pet_spook_multiplier",
        mounted_move_cost_multiplier: "pet_mounted_move_cost_multiplier",
      });
      if (Array.isArray(slotTable.install_qualities)) {
        out.pet_install_qualities = normStaticQualities(
          slotTable.install_qualities,
        );
      }
      break;
    }
    case "engine": {
      copyMappedFields(slotTable, out, { displacement: "displacement" });
      break;
    }
    case "brewing":
    case "composting": {
      const timeField = slotField === "brewing" ? "brew_time" : "compost_time";
      const resField =
        slotField === "brewing" ? "brew_results" : "compost_results";
      if (slotTable.duration !== undefined) out[timeField] = slotTable.duration;
      if (Array.isArray(slotTable.products)) {
        out[resField] = slotTable.products.map((p) => {
          if (typeof p === "string") return p;
          const entry = { item: p.item };
          copyMappedFields(p, entry, { variant: "variant", count: "count" });
          return entry;
        });
      }
      break;
    }
    case "seed": {
      if (slotTable.plant_name !== undefined) {
        out.plant_name = text(slotTable.plant_name);
      }
      copyMappedFields(slotTable, out, {
        fruit: "fruit",
        growth_temperature: "growth_temp",
        required_terrain_flag: "required_terrain_flag",
        drop_seeds: "seeds",
        water_consumption: "water_consumption",
        byproducts: "byproducts",
      });
      if (Array.isArray(slotTable.growth_stages)) {
        out.growth_stages = slotTable.growth_stages.map((s) => ({
          [s.stage]: s.duration,
        }));
      }
      if (isPlainObject(slotTable.climate)) {
        out.crop_climate = { ...slotTable.climate };
      }
      break;
    }
    case "milling": {
      copyMappedFields(slotTable, out, {
        result: "into",
        recipe: "recipe",
        conversion_rate: "conversion_rate",
      });
      break;
    }
    case "comestible": {
      if (Array.isArray(slotTable.addictions)) {
        out.addiction_type = slotTable.addictions.map((a) =>
          typeof a === "string"
            ? a
            : { addiction: a.id, potential: a.potential },
        );
      } else if (slotTable.addiction !== undefined) {
        out.addiction_type = slotTable.addiction;
      }
      copyMappedFields(slotTable, out, {
        kind: "comestible_type",
        tool: "tool",
        cooks_like: "cooks_like",
        eats_like: "eats_like",
        smoking_result: "smoking_result",
        cooked_item: "cook_result",
        cooking_energy: "cook_cost_energy",
        servings: "charges",
        calories: "calories",
        fun: "fun",
        quench: "quench",
        healthy: "healthy",
        stimulation: "stim",
        sensitivity: "sensitive",
        sleepiness: "sleepiness_mod",
        parasites: "parasites",
        addiction_potential: "addiction_potential",
        monotony_penalty: "monotony_penalty",
        freezing_point: "freezing_point",
        shelf_life: "spoils_in",
        pet_food: "petfood",
      });
      if (Array.isArray(slotTable.vitamins)) {
        out.vitamins = normStaticVitamins(slotTable.vitamins);
      }
      if (isPlainObject(slotTable.rot_spawn)) {
        out.rot_spawn = normStaticRotSpawn(slotTable.rot_spawn);
      }
      if (Array.isArray(slotTable.contamination)) {
        out.contamination = normStaticContamination(slotTable.contamination);
      }
      break;
    }
    case "bionic": {
      copyMappedFields(slotTable, out, {
        difficulty: "difficulty",
        upgrade: "is_upgrade",
        installation: "installation_data",
        bionic_id: "bionic_id",
      });
      break;
    }
    case "wheel": {
      copyMappedFields(slotTable, out, {
        diameter: "diameter",
        width: "width",
      });
      break;
    }
    case "ammunition": {
      copyMappedFields(slotTable, out, {
        type: "ammo_type",
        casing: "casing",
        drop: "drop",
        range: "range",
        dispersion: "dispersion",
        recoil: "recoil",
        recovery_chance: "recovery_chance",
        count: "count",
        loudness: "loudness",
        projectile_count: "projectile_count",
        shot_spread: "shot_spread",
        drop_chance: "drop_chance",
        range_multiplier: "range_multiplier",
        critical_multiplier: "critical_multiplier",
        drop_active: "drop_active",
        show_stats: "show_stats",
        effects: "effects",
      });
      if (slotTable.damage !== undefined) {
        out.damage = normStaticDamage(slotTable.damage);
      }
      if (slotTable.shot_damage !== undefined) {
        out.shot_damage = normStaticDamage(slotTable.shot_damage);
      }
      if (Array.isArray(slotTable.barrel_dispersion)) {
        out.dispersion_modifier = slotTable.barrel_dispersion.map((b) => ({
          barrel_length: b.length,
          dispersion: b.dispersion,
        }));
      }
      break;
    }
    case "magazine": {
      copyMappedFields(slotTable, out, {
        ammunition: "ammo_type",
        default_ammo: "default_ammo",
        linkage: "linkage",
        capacity: "capacity",
        count: "count",
        reload_time: "reload_time",
        jam_multiplier: "mag_jam_mult",
      });
      break;
    }
    case "gun": {
      if (slotTable.skill !== undefined) out.skill = plainStr(slotTable.skill);
      copyMappedFields(slotTable, out, {
        barrel_volume: "barrel_volume",
        barrel_length: "barrel_length",
        energy_drain: "energy_drain",
        bolt_cycle_sound: "bolt_cycle_sound",
        bolt_release_sound: "bolt_release_sound",
        hammer_cock_sound: "hammer_cock_sound",
        clip_eject: "clip_eject",
        clip_eject_sound: "clip_eject_sound",
        open_bolt: "open_bolt",
        open_bolt_auto: "open_bolt_auto",
        reload_fills_chamber: "reload_fills_chamber",
        bolt_hold_open: "bolt_hold_open",
        range: "range",
        dispersion: "dispersion",
        sight_dispersion: "sight_dispersion",
        recoil: "recoil",
        handling: "handling",
        durability: "durability",
        loudness: "loudness",
        clip_size: "clip_size",
        reload_time: "reload",
        reload_noise_volume: "reload_noise_volume",
        blackpowder_tolerance: "blackpowder_tolerance",
        min_cycle_recoil: "min_cycle_recoil",
        ammo_per_shot: "ammo_to_fire",
        chamber_capacity: "chamber_capacity",
        bolt_cycle_time: "bolt_cycle_time",
        bolt_cycle_noise_volume: "bolt_cycle_noise_volume",
        hammer_cock_time: "hammer_cock_time",
        hammer_cock_noise_volume: "hammer_cock_noise_volume",
        da_dispersion_penalty: "da_dispersion_penalty",
        clip_eject_noise_volume: "clip_eject_noise_volume",
        heat_per_shot: "heat_per_shot",
        cooling: "cooling_value",
        overheat_threshold: "overheat_threshold",
        jam_multiplier: "gun_jam_mult",
        ammunition: "ammo",
        built_in_mods: "built_in_mods",
        default_mods: "default_mods",
        effects: "ammo_effects",
      });
      if (slotTable.injuries !== undefined && slotTable.injuries !== null) {
        out.hurt_part_when_fired = asKeyedObject(slotTable.injuries);
      }
      for (const nf of [
        "reload_noise",
        "bolt_cycle_noise",
        "hammer_cock_noise",
        "clip_eject_noise",
      ]) {
        if (slotTable[nf] !== undefined) out[nf] = text(slotTable[nf]);
      }
      if (slotTable.damage !== undefined) {
        out.ranged_damage = normStaticDamage(slotTable.damage);
      }
      if (Array.isArray(slotTable.modes)) {
        out.modes = normStaticGunModes(slotTable.modes);
      }
      if (Array.isArray(slotTable.mod_locations)) {
        out.valid_mod_locations = normStaticCountedIds(slotTable.mod_locations);
      }
      if (isPlainObject(slotTable.firing_requirements)) {
        out.firing_requirements = {};
        for (const [modeId, reqs] of Object.entries(
          slotTable.firing_requirements,
        )) {
          if (Array.isArray(reqs)) {
            out.firing_requirements[modeId] = reqs.map((r) => ({
              pocket: r.pocket,
              qty: r.count,
            }));
          }
        }
      }
      break;
    }
    case "gunmod": {
      applyStaticItemMod(slotTable, out);
      if (slotTable.location !== undefined) {
        out.location = plainStr(slotTable.location);
      }
      copyMappedFields(slotTable, out, {
        install_time: "install_time",
        barrel_length: "barrel_length",
        energy_drain_modifier: "energy_drain_modifier",
        loudness_modifier: "loudness_modifier",
        to_hit_modifier: "to_hit_mod",
        dispersion_modifier: "dispersion_modifier",
        field_of_view: "field_of_view",
        sight_dispersion: "sight_dispersion",
        aim_speed: "aim_speed",
        handling_modifier: "handling_modifier",
        range_modifier: "range_modifier",
        consume_chance: "consume_chance",
        consume_divisor: "consume_divisor",
        ammo_per_shot_modifier: "ammo_to_fire_modifier",
        min_cycle_recoil: "overwrite_min_cycle_recoil",
        reload_modifier: "reload_modifier",
        strength_modifier: "min_str_required_mod",
        prone_strength_modifier: "min_str_required_mod_if_prone",
        loudness_multiplier: "loudness_multiplier",
        aim_speed_modifier: "aim_speed_modifier",
        range_multiplier: "range_multiplier",
        shot_spread_modifier: "shot_spread_multiplier_modifier",
        energy_drain_multiplier: "energy_drain_multiplier",
        ammo_per_shot_multiplier: "ammo_to_fire_multiplier",
        weight_multiplier: "weight_multiplier",
        overheat_threshold_modifier: "overheat_threshold_modifier",
        overheat_threshold_multiplier: "overheat_threshold_multiplier",
        cooling_modifier: "cooling_value_modifier",
        cooling_multiplier: "cooling_value_multiplier",
        heat_per_shot_modifier: "heat_per_shot_modifier",
        heat_per_shot_multiplier: "heat_per_shot_multiplier",
        bayonet: "is_bayonet",
        visible_when_installed: "is_visible_when_installed",
        effects: "ammo_effects",
        hidden_modes: "hide_modes",
        incompatible_mods: "blacklist_mod",
        incompatible_slots: "blacklist_slot",
      });
      if (Array.isArray(slotTable.targets)) {
        out.mod_targets = slotTable.targets.map((t) => plainStr(t));
      }
      if (Array.isArray(slotTable.added_slots)) {
        out.add_mod = normStaticCountedIds(slotTable.added_slots);
      }
      if (slotTable.damage_modifier !== undefined) {
        out.damage_modifier = normStaticDamage(slotTable.damage_modifier);
      }
      if (Array.isArray(slotTable.modes)) {
        out.mode_modifier = normStaticGunModes(slotTable.modes);
      }
      break;
    }
    case "toolmod": {
      applyStaticItemMod(slotTable, out);
      break;
    }
    case "artifact": {
      if (Array.isArray(slotTable.enchantments)) {
        out.passive_effects = slotTable.enchantments.map((e) => {
          if (typeof e === "string") return { id: e };
          const p = { id: e.id };
          copyMappedFields(e, p, { has: "has", condition: "condition" });
          return p;
        });
      }
      if (isPlainObject(slotTable.charge)) {
        out.charge_info = {};
        copyMappedFields(slotTable.charge, out.charge_info, {
          recharge_type: "recharge_type",
          recharge_condition: "recharge_condition",
          interval: "time",
          charges: "charges",
          charges_per_use: "charges_per_use",
          max_charges: "max_charges",
          regenerate_ammo: "regenerate_ammo",
        });
      }
      break;
    }
    case "book": {
      copyMappedFields(slotTable, out, {
        skill: "read_skill",
        read_skill: "read_skill",
        martial_art: "martial_art",
        required_level: "required_level",
        max_level: "max_level",
        maximum_level: "max_level",
        intelligence: "intelligence",
        time: "time",
        fun: "fun",
        chapters: "chapters",
      });
      if (Array.isArray(slotTable.proficiencies)) {
        out.proficiencies = slotTable.proficiencies.map((p) => {
          const b = { proficiency: p.proficiency ?? p.id };
          copyMappedFields(p, b, {
            time_factor: "time_factor",
            fail_factor: "fail_factor",
            include_prereqs: "include_prereqs",
          });
          return b;
        });
      }
      break;
    }
  }
}

function applyStaticItemInheritance(inh, out) {
  if (!isPlainObject(inh)) return;
  if (isPlainObject(inh.add)) {
    const ext = {};
    copyMappedFields(inh.add, ext, {
      flags: "flags",
      pet_food: "petfood",
      materials: "material",
      techniques: "techniques",
      weapon_categories: "weapon_category",
      projectile_effects: "effects",
      firing_effects: "ammo_effects",
    });
    if (Array.isArray(inh.add.vitamins)) {
      ext.vitamins = normStaticVitamins(inh.add.vitamins);
    }
    if (isPlainObject(inh.add.rot_spawn)) {
      ext.rot_spawn = normStaticRotSpawn(inh.add.rot_spawn);
    }
    if (Array.isArray(inh.add.variants)) {
      ext.variants = normStaticVariants(inh.add.variants);
    }
    if (Array.isArray(inh.add.mod_locations)) {
      ext.valid_mod_locations = normStaticCountedIds(inh.add.mod_locations);
    }
    if (Array.isArray(inh.add.qualities)) {
      ext.qualities = normStaticQualities(inh.add.qualities);
    }
    if (Array.isArray(inh.add.contamination)) {
      ext.contamination = normStaticContamination(inh.add.contamination);
    }
    if (Object.keys(ext).length > 0) out.extend = ext;
  }
  if (isPlainObject(inh.remove)) {
    const del = {};
    if (inh.remove.flags !== undefined) {
      del.flags = Array.isArray(inh.remove.flags)
        ? inh.remove.flags
        : [inh.remove.flags];
    }
    copyMappedFields(inh.remove, del, {
      materials: "material",
      projectile_effects: "effects",
      firing_effects: "ammo_effects",
    });
    if (Array.isArray(inh.remove.qualities)) {
      del.qualities =
        typeof inh.remove.qualities[0] === "string"
          ? inh.remove.qualities
          : normStaticQualities(inh.remove.qualities);
    }
    if (Array.isArray(inh.remove.vitamins)) {
      del.vitamins = normStaticVitamins(inh.remove.vitamins);
    }
    if (Object.keys(del).length > 0) out.delete = del;
  }
  if (isPlainObject(inh.scale)) {
    const prop = {};
    copyMappedFields(inh.scale, prop, {
      mass: "weight",
      volume: "volume",
      length: "longest_side",
      price: "price",
      survival_price: "price_postapoc",
      warmth: "warmth",
      calories: "calories",
      healthy: "healthy",
      encumbrance: "encumbrance",
      fun: "fun",
      quench: "quench",
      parasites: "parasites",
      dispersion: "dispersion",
      sight_dispersion: "sight_dispersion",
      recoil: "recoil",
      range: "range",
      shot_spread: "shot_spread",
      loudness: "loudness",
      count: "count",
      reload_time: "reload",
    });
    if (inh.scale.melee_damage !== undefined && inh.scale.melee_damage !== null) {
      prop.melee_damage = asKeyedObject(inh.scale.melee_damage);
    }
    if (inh.scale.damage !== undefined) {
      prop.damage = normStaticDamage(inh.scale.damage);
    }
    if (inh.scale.shot_damage !== undefined) {
      prop.shot_damage = normStaticDamage(inh.scale.shot_damage);
    }
    if (inh.scale.ranged_damage !== undefined) {
      prop.ranged_damage = normStaticDamage(inh.scale.ranged_damage);
    }
    if (Object.keys(prop).length > 0) out.proportional = prop;
  }
  if (isPlainObject(inh.offset)) {
    const rel = {};
    copyMappedFields(inh.offset, rel, {
      mass: "weight",
      volume: "volume",
      price: "price",
      survival_price: "price_postapoc",
      barrel_volume: "barrel_volume",
      warmth: "warmth",
      fun: "fun",
      quench: "quench",
      range: "range",
      dispersion: "dispersion",
      recoil: "recoil",
      accuracy: "to_hit",
    });
    if (
      inh.offset.melee_damage !== undefined &&
      inh.offset.melee_damage !== null
    ) {
      rel.melee_damage = asKeyedObject(inh.offset.melee_damage);
    }
    if (inh.offset.damage !== undefined) {
      rel.damage = normStaticDamage(inh.offset.damage);
    }
    if (inh.offset.ranged_damage !== undefined) {
      rel.ranged_damage = normStaticDamage(inh.offset.ranged_damage);
    }
    if (Array.isArray(inh.offset.qualities)) {
      rel.qualities = normStaticQualities(inh.offset.qualities);
    }
    if (Object.keys(rel).length > 0) out.relative = rel;
  }
}

function normalizeDefineItem(rec) {
  const opts = isPlainObject(rec.opts) ? rec.opts : {};
  const out = { type: "ITEM" };
  applyCommonInheritance(opts, out);

  const presentSlotFields = [];
  for (const [slotField] of STATIC_ITEM_SLOTS) {
    if (opts[slotField] !== undefined && opts[slotField] !== null) {
      presentSlotFields.push(slotField);
    } else if (
      slotField === "ammunition" &&
      isTableLike(opts.ammo) &&
      opts.ammunition === undefined
    ) {
      presentSlotFields.push("ammunition");
    }
  }

  let orderedSlotFields = presentSlotFields;
  if (Array.isArray(opts.subtype_order) && opts.subtype_order.length > 0) {
    const ordered = [];
    for (const sf of opts.subtype_order) {
      if (STATIC_ITEM_SLOT_MAP.has(sf)) ordered.push(sf);
    }
    for (const sf of presentSlotFields) {
      if (!ordered.includes(sf)) ordered.push(sf);
    }
    orderedSlotFields = ordered;
  }

  if (orderedSlotFields.length > 0) {
    out.subtypes = orderedSlotFields.map((sf) => STATIC_ITEM_SLOT_MAP.get(sf));
  }

  if (opts.name !== undefined) {
    out.name = text(opts.name, { allowPlural: true });
  }
  if (opts.description !== undefined) {
    out.description = text(opts.description);
  }

  copyMappedFields(opts, out, {
    symbol: "symbol",
    color: "color",
    category: "category",
    looks_like: "looks_like",
    ascii_picture: "ascii_picture",
    variant_kind: "variant_type",
    phase: "phase",
    display_type: "display_type",
    default_container: "container",
    repair_like: "repairs_like",
    mass: "weight",
    volume: "volume",
    length: "longest_side",
    integral_mass: "integral_weight",
    integral_volume: "integral_volume",
    integral_length: "integral_longest_side",
    price: "price",
    survival_price: "price_postapoc",
    revert_to: "revert_to",
    e_port: "e_port",
    ememory_size: "ememory_size",
    transfer_rate: "etransfer_rate",
    nanofab_template_group: "nanofab_template_group",
    template_requirements: "template_requirements",
    trait_group: "trait_group",
    countdown_interval: "countdown_interval",
    stackable: "stackable",
    expand_snippets: "expand_snippets",
    sealed_container: "sealed",
    explode_in_fire: "explode_in_fire",
    stack_size: "stack_size",
    light: "light",
    max_worn: "max_worn",
    min_strength: "min_strength",
    throwing_recovery_chance: "thrown_recovery_chance",
    max_energy_shield_hp: "max_energy_shield_hp",
    fertilizer_quality: "fertilizer_quality",
    solar_efficiency: "solar_efficiency",
    color_grading_mask: "color_grading_mask",
    flags: "flags",
    techniques: "techniques",
    repair_materials: "repairs_with",
    emissions: "emits",
    weapon_categories: "weapon_category",
    e_ports_banned: "e_ports_banned",
    accuracy: "to_hit",
  });

  for (const [luaKey, jsonKey] of [
    ["replace_materials", "replace_materials"],
    ["melee_damage", "melee_damage"],
    ["properties", "properties"],
    ["variables", "variables"],
  ]) {
    if (opts[luaKey] !== undefined && opts[luaKey] !== null) {
      out[jsonKey] = asKeyedObject(opts[luaKey]);
    }
  }

  if (typeof opts.snippet_category === "string") {
    out.snippet_category = opts.snippet_category;
  } else if (Array.isArray(opts.snippet_category)) {
    out.snippet_category = opts.snippet_category.map((e) => ({
      id: e.id,
      text: text(e.text),
    }));
  }

  if (Array.isArray(opts.materials)) {
    out.material = normStaticMaterials(opts.materials, false);
  }
  if (opts.thrown_damage !== undefined) {
    out.thrown_damage = normStaticDamage(opts.thrown_damage);
  }
  if (opts.mounted_charge === false) {
    out.mounted_charge = null;
  } else if (isPlainObject(opts.mounted_charge)) {
    out.mounted_charge = {
      max_steps: opts.mounted_charge.max_steps,
      damage_type: opts.mounted_charge.damage_type,
      multiplier_per_step: opts.mounted_charge.multiplier_per_step,
      max_multiplier: opts.mounted_charge.max_multiplier,
    };
  }
  if (Array.isArray(opts.pockets)) {
    out.pocket_data = normStaticPockets(opts.pockets);
  }
  if (Array.isArray(opts.variants)) {
    out.variants = normStaticVariants(opts.variants);
  }
  if (Array.isArray(opts.conditional_names)) {
    out.conditional_names = opts.conditional_names.map((n) => {
      const cn = {};
      copyMappedFields(n, cn, {
        kind: "type",
        key: "condition",
        value: "value",
      });
      if (n.name !== undefined) cn.name = text(n.name, { allowPlural: true });
      return cn;
    });
  }
  if (Array.isArray(opts.faults)) {
    out.faults = opts.faults.map((f) => {
      const fo = {};
      copyMappedFields(f, fo, {
        fault: "fault",
        group: "fault_group",
        weight: "weight",
        weight_multiplier: "weight_mult",
        weight_override: "weight_override",
        weight_add: "weight_add",
      });
      return fo;
    });
  }
  if (Array.isArray(opts.qualities)) {
    out.qualities = normStaticQualities(opts.qualities);
  }
  if (Array.isArray(opts.charged_qualities)) {
    out.charged_qualities = normStaticQualities(opts.charged_qualities);
  }
  if (isPlainObject(opts.memory_card)) {
    out.memory_card = {};
    copyMappedFields(opts.memory_card, out.memory_card, {
      data_chance: "data_chance",
      recipes_chance: "recipes_chance",
      recipes_amount: "recipes_amount",
      recipes_level_min: "recipes_level_min",
      recipes_level_max: "recipes_level_max",
      recipes_categories: "recipes_categories",
    });
  }
  if (Array.isArray(opts.minimum_skills)) {
    out.min_skills = normStaticCountedIds(opts.minimum_skills);
  }

  for (const sf of orderedSlotFields) {
    const slotData =
      sf === "ammunition" && opts.ammunition === undefined
        ? opts.ammo
        : opts[sf];
    if (isPlainObject(slotData)) {
      applyStaticItemSlot(sf, slotData, out);
    }
  }

  if (isPlainObject(opts.transform_into)) {
    out.transform_into = normStaticTransformation(opts.transform_into);
  }
  if (isPlainObject(opts.blast)) {
    out.explosion = normStaticBlast(opts.blast);
  }
  if (Array.isArray(opts.use_actions)) {
    out.use_action = opts.use_actions
      .map(normStaticNativeAction)
      .filter((x) => x !== undefined);
  }
  if (Array.isArray(opts.tick_actions)) {
    out.tick_action = opts.tick_actions
      .map(normStaticNativeAction)
      .filter((x) => x !== undefined);
  }
  if (opts.countdown_action !== undefined) {
    out.countdown_action = normStaticNativeAction(opts.countdown_action);
  }
  if (opts.drop_action !== undefined) {
    out.drop_action = normStaticNativeAction(opts.drop_action);
  }
  if (isPlainObject(opts.inheritance)) {
    applyStaticItemInheritance(opts.inheritance, out);
  }

  out.__filename = formatFilename(rec);
  return out;
}

const LUA_HOOK_ONLY_ITEM_METHODS = new Set([
  "clear_use_actions",
  "on_use",
  "clear_tick_actions",
  "on_tick",
  "on_consume",
]);

function isSelfCopyHookOverlay(rec, opts, calls) {
  if (rec.op !== "replace" && rec.op !== "upsert" && rec.kind !== "edit_item") {
    return false;
  }
  if (typeof opts.id !== "string" || !opts.id) return false;
  const isSelfCopy =
    opts.copy_from === opts.id ||
    (rec.kind === "edit_item" && Object.keys(opts).length === 1);
  if (!isSelfCopy) return false;
  for (const k of Object.keys(opts)) {
    if (k !== "id" && k !== "copy_from") return false;
  }
  return calls.every((c) => LUA_HOOK_ONLY_ITEM_METHODS.has(c[0]));
}

function normBuilderDamageList(entries) {
  if (!Array.isArray(entries)) return undefined;
  const list = entries.map(normStaticDamageUnit);
  return list.length === 1 ? list[0] : list;
}

function normBuilderTransformAction(options) {
  if (!isPlainObject(options)) return undefined;
  const isDelayed = options.minimum_age_turns !== undefined;
  const out = { type: isDelayed ? "delayed_transform" : "transform" };
  if (isPlainObject(options.result)) {
    normStaticTransformation(options.result, out);
  }
  copyMappedFields(options, out, {
    moves: "moves",
    need_empty: "need_empty",
    need_wielding: "need_wielding",
    need_worn: "need_worn",
    chance: "chance",
    sound_volume: "sound_volume",
    need_charges: "need_charges",
    need_fire: "need_fire",
    ammo_scale: "ammo_scale",
    set_timer: "set_timer",
  });
  if (options.message !== undefined) out.msg = text(options.message);
  if (options.menu_text !== undefined) out.menu_text = text(options.menu_text);
  if (options.damage_failure_message !== undefined) {
    out.damage_failure_msg = text(options.damage_failure_message);
  }
  if (options.need_charges_message !== undefined) {
    out.need_charges_msg = text(options.need_charges_message);
  }
  if (options.need_fire_message !== undefined) {
    out.need_fire_msg = text(options.need_fire_message);
  }
  if (isDelayed) {
    out.transform_age = options.minimum_age_turns;
    if (options.not_ready_message !== undefined) {
      out.not_ready_msg = text(options.not_ready_message);
    }
  }
  return out;
}

function normBuilderPocket(options, pocketType) {
  const p = isPlainObject(options) ? options : {};
  const out = { pocket_type: pocketType };
  if (pocketType === "MAGAZINE") {
    if (isPlainObject(p.ammo_capacities)) {
      out.ammo_restriction = { ...p.ammo_capacities };
    }
  } else {
    if (p.max_volume_ml !== undefined) {
      out.max_contains_volume = mlToVolume(p.max_volume_ml);
    }
    if (p.max_weight_milligrams !== undefined) {
      out.max_contains_weight = milligramsToMass(p.max_weight_milligrams);
    }
    if (p.max_item_length_mm !== undefined) {
      out.max_item_length = mmToLength(p.max_item_length_mm);
    }
    if (p.max_item_volume_ml !== undefined) {
      out.max_item_volume = mlToVolume(p.max_item_volume_ml);
    }
    if (p.min_item_volume_ml !== undefined) {
      out.min_item_volume = mlToVolume(p.min_item_volume_ml);
    }
    if (p.min_item_length_mm !== undefined) {
      out.min_item_length = mmToLength(p.min_item_length_mm);
    }
    if (p.volume_encumber_modifier !== undefined) {
      out.volume_encumber_modifier = p.volume_encumber_modifier;
    }
  }
  if (pocketType === "E_FILE_STORAGE" && p.memory_kb !== undefined) {
    out.ememory_max = kbToMemory(p.memory_kb);
  }
  if (p.magazine_well_ml !== undefined) {
    out.magazine_well = mlToVolume(p.magazine_well_ml);
  }
  copyMappedFields(p, out, {
    moves: "moves",
    weight_multiplier: "weight_multiplier",
    spoil_multiplier: "spoil_multiplier",
    volume_multiplier: "volume_multiplier",
    watertight: "watertight",
    airtight: "airtight",
    open_container: "open_container",
    transparent: "transparent",
    fire_protection: "fire_protection",
    rigid: "rigid",
    holster: "holster",
    forbidden: "forbidden",
    allowed_materials: "material_restriction",
    default_magazine: "default_magazine",
    allowed_items: "item_restriction",
  });
  const allowedFlags =
    p.allowed_flags ?? (pocketType === "MAGAZINE_WELL" ? p.flags : undefined);
  if (Array.isArray(allowedFlags)) {
    out.flag_restriction = allowedFlags;
  }
  if (p.sealed_spoil_multiplier !== undefined) {
    out.sealed_data = { spoil_multiplier: p.sealed_spoil_multiplier };
  }
  if (p.description !== undefined) {
    out.description = text(p.description);
  }
  return out;
}

function normalizeBuilderItem(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  if (isSelfCopyHookOverlay(rec, opts, calls)) {
    return [];
  }

  const out = { type: "ITEM" };
  applyCommonInheritance(opts, out);
  const hasCopyFrom = Boolean(out["copy-from"]);
  const subtypes = [];

  if (opts.name !== undefined) {
    out.name = text(opts.name, { allowPlural: true });
  } else if (!hasCopyFrom && !out.abstract && typeof opts.id === "string") {
    out.name = { str: opts.id };
  }
  if (opts.description !== undefined) {
    out.description = text(opts.description);
  }
  if (opts.symbol !== undefined) {
    out.symbol = opts.symbol;
  } else if (!hasCopyFrom) {
    out.symbol = "?";
  }
  if (opts.color !== undefined) {
    out.color = opts.color;
  } else if (!hasCopyFrom) {
    out.color = "white";
  }

  copyMappedFields(opts, out, {
    category: "category",
    looks_like: "looks_like",
    ascii_picture: "ascii_picture",
    snippet_category: "snippet_category",
    variant_kind: "variant_type",
    melee_to_hit: "to_hit",
    melee_accuracy: "to_hit",
    stackable: "stackable",
    stack_size: "stack_size",
    light: "light",
    max_worn: "max_worn",
    insulation: "insulation",
    expand_snippets: "expand_snippets",
    phase: "phase",
    fall_damage_reduction: "fall_damage_reduction",
    repair_like: "repairs_like",
    source_monster: "source_monster",
    throwing_recovery_chance: "thrown_recovery_chance",
    display_type: "display_type",
    techniques: "techniques",
    weapon_categories: "weapon_category",
    field_emissions: "emits",
    repair_materials: "repairs_with",
    default_container: "container",
    color_grading_mask: "color_grading_mask",
  });

  if (opts.mass_grams !== undefined) {
    out.weight = gramsToMass(opts.mass_grams);
  } else if (opts.mass_milligrams !== undefined) {
    out.weight = milligramsToMass(opts.mass_milligrams);
  }
  if (opts.volume_ml !== undefined) {
    out.volume = mlToVolume(opts.volume_ml);
  }
  if (opts.longest_side_mm !== undefined) {
    out.longest_side = mmToLength(opts.longest_side_mm);
  }
  if (opts.price_cents !== undefined) {
    out.price = centsToMoney(opts.price_cents);
  }
  if (opts.price_postapoc_cents !== undefined) {
    out.price_postapoc = centsToMoney(opts.price_postapoc_cents);
  }
  if (opts.electronic_size_kb !== undefined) {
    out.ememory_size = kbToMemory(opts.electronic_size_kb);
  }
  if (opts.countdown_turns !== undefined) {
    out.countdown_interval = turnsToHumanDuration(opts.countdown_turns);
  }
  if (opts.capture_capacity !== undefined) {
    out.properties = {
      ...(out.properties || {}),
      creature_size_capacity: opts.capture_capacity,
    };
  }
  if (Array.isArray(opts.charged_qualities)) {
    out.charged_qualities = normStaticQualities(opts.charged_qualities);
  }
  if (isPlainObject(opts.minimum_skills)) {
    out.min_skills = Object.entries(opts.minimum_skills).map(([k, v]) => [
      k,
      v,
    ]);
  }

  let materials = [];
  const replaceMaterials = {};
  let flags = [];
  let clearedFlags = false;
  let meleeDamage = {};
  let clearedMelee = false;
  const qualities = [];
  const replaceQualities = Boolean(opts.replace_qualities);
  const qualityAdjustments = [];
  const pockets = [];
  const replacePockets = Boolean(opts.replace_pockets);
  const ammoPocket = {};
  const magazineAmmo = {};
  let magazineCapacity = opts.magazine_capacity;
  const faults = [];
  const armorPortions = [];
  let useActions = [];
  let clearedUseActions = false;
  let tickActions = [];
  let clearedTickActions = false;
  const comestibleVitamins = [];
  const passiveEnchantments = [];

  const extend = {};
  const del = {};
  const relative = {};
  const proportional = {};

  if (isNonEmptyArray(opts.remove_techniques)) {
    del.techniques = opts.remove_techniques;
  }
  if (isNonEmptyArray(opts.remove_qualities)) {
    del.qualities = opts.remove_qualities;
  }

  for (const [method, a1, a2, a3] of calls) {
    switch (method) {
      case "mass_grams":
      case "mass":
        out.weight = gramsToMass(a1);
        break;
      case "mass_milligrams":
        out.weight = milligramsToMass(a1);
        break;
      case "volume_ml":
      case "volume":
        out.volume = mlToVolume(a1);
        break;
      case "price_cents":
      case "price":
        out.price = centsToMoney(a1);
        break;
      case "price_postapoc_cents":
      case "price_postapoc":
        out.price_postapoc = centsToMoney(a1);
        break;
      case "material":
        materials.push({ id: a1, portions: a2 ?? 1 });
        break;
      case "replace_material":
        replaceMaterials[a1] = a2;
        break;
      case "flag":
        if (!flags.includes(a1)) flags.push(a1);
        break;
      case "clear_flags":
        clearedFlags = true;
        flags = [];
        break;
      case "melee_damage":
      case "melee":
        meleeDamage[a1] = a2;
        break;
      case "clear_melee_damage":
        clearedMelee = true;
        meleeDamage = {};
        break;
      case "adjust_melee_damage":
        if (isPlainObject(a1)) {
          if (isPlainObject(a1.factors)) {
            proportional.melee_damage = {
              ...(proportional.melee_damage || {}),
              ...a1.factors,
            };
          }
          if (isPlainObject(a1.bonuses)) {
            relative.melee_damage = {
              ...(relative.melee_damage || {}),
              ...a1.bonuses,
            };
          }
        }
        break;
      case "adjust_measurements":
        if (isPlainObject(a1)) {
          const measMap = [
            ["mass_milligrams", "weight", milligramsToMass],
            ["volume_ml", "volume", mlToVolume],
            ["longest_side_mm", "longest_side", mmToLength],
            ["price_cents", "price", centsToMoney],
            ["price_postapoc_cents", "price_postapoc", centsToMoney],
            ["melee_to_hit", "to_hit", (v) => v],
          ];
          for (const [luaKey, jsonKey, fmtOffset] of measMap) {
            const adj = a1[luaKey];
            if (!isPlainObject(adj)) continue;
            if (adj.factor !== undefined) {
              proportional[jsonKey] = adj.factor;
            } else if (adj.offset !== undefined) {
              relative[jsonKey] = fmtOffset(adj.offset);
            }
          }
        }
        break;
      case "throwing_damage":
        out.thrown_damage = normStaticDamage(a1);
        break;
      case "throw_correction":
        if (isPlainObject(a1)) {
          const tc = {};
          copyMappedFields(a1, tc, {
            required_flags: "required_flags",
            allowed_ammo: "allowed_ammo",
            full_bonus_skill: "full_bonus_skill",
            damage_multiplier: "damage_multiplier",
            range_multiplier: "range_multiplier",
            stamina_multiplier: "stamina_multiplier",
            dispersion_multiplier: "dispersion_multiplier",
            speed_multiplier: "speed_multiplier",
            weight_multiplier: "weight_multiplier",
          });
          if (a1.min_mass_milligrams !== undefined) {
            tc.min_weight = milligramsToMass(a1.min_mass_milligrams);
          }
          if (a1.max_mass_milligrams !== undefined) {
            tc.max_weight = milligramsToMass(a1.max_mass_milligrams);
          }
          if (a1.max_volume_ml !== undefined) {
            tc.max_volume = mlToVolume(a1.max_volume_ml);
          }
          if (a1.max_length_mm !== undefined) {
            tc.max_length = mmToLength(a1.max_length_mm);
          }
          out.throw_correction = tc;
        } else {
          out.throw_correction = null;
        }
        break;
      case "magazine_ammo":
        magazineAmmo[a1] = a2;
        break;
      case "magazine_capacity":
        magazineCapacity = a1;
        break;
      case "fault":
        faults.push({ fault: a1, weight: a2 });
        break;
      case "fault_group": {
        const fg = { fault_group: a1 };
        if (isPlainObject(a2)) {
          copyMappedFields(a2, fg, {
            weight_override: "weight_override",
            weight_add: "weight_add",
            weight_multiplier: "weight_mult",
          });
        }
        faults.push(fg);
        break;
      }
      case "mounted_charge":
        if (isPlainObject(a1)) {
          out.mounted_charge = {
            max_steps: a1.max_steps,
            damage_type: a1.damage_type ?? "stab",
            multiplier_per_step: a1.multiplier_per_step ?? 0.1,
            max_multiplier: a1.max_multiplier ?? 1.5,
          };
        }
        break;
      case "clear_mounted_charge":
        out.mounted_charge = null;
        break;
      case "quality":
        qualities.push(
          a3 !== undefined && a3 !== 1 ? { id: a1, level: a2, speed: a3 } : [a1, a2],
        );
        break;
      case "adjust_quality":
        qualityAdjustments.push([a1, a2]);
        break;
      case "variants":
        if (Array.isArray(a1)) {
          out.variants = normStaticVariants(a1);
        }
        break;
      case "conditional_names":
        if (Array.isArray(a1)) {
          out.conditional_names = a1.map((rule) => {
            const cn = {
              type: CONDITIONAL_NAME_TYPE_MAP[rule.kind] ?? rule.kind,
              condition: rule.key,
            };
            if (rule.value !== undefined) cn.value = rule.value;
            if (rule.name !== undefined) {
              cn.name = text(rule.name, { allowPlural: true });
            }
            return cn;
          });
        }
        break;
      case "ammunition":
        pushSubtype(subtypes, "AMMO");
        if (isPlainObject(a1)) {
          copyMappedFields(a1, out, {
            type: "ammo_type",
            count: "count",
            stack_size: "stack_size",
            dispersion: "dispersion",
            loudness: "loudness",
            recovery_chance: "recovery_chance",
          });
          if (a1.damage !== undefined) {
            out.damage = normBuilderDamageList(a1.damage);
          }
        }
        break;
      case "comestible":
        pushSubtype(subtypes, "COMESTIBLE");
        if (isPlainObject(a1)) {
          copyMappedFields(a1, out, {
            type: "comestible_type",
            calories: "calories",
            fun: "fun",
            healthy: "healthy",
            quench: "quench",
            freezing_point_celsius: "freezing_point",
            charges: "charges",
            stack_size: "stack_size",
          });
          if (a1.spoils_in_turns !== undefined) {
            out.spoils_in =
              a1.spoils_in_turns === 0
                ? 0
                : turnsToHumanDuration(a1.spoils_in_turns);
          }
        }
        break;
      case "vitamin":
        comestibleVitamins.push([a1, a2]);
        break;
      case "book":
        pushSubtype(subtypes, "BOOK");
        if (isPlainObject(a1)) {
          if (a1.skill) out.read_skill = a1.skill;
          if (a1.martial_art) out.martial_art = a1.martial_art;
          if (a1.required_level) out.required_level = a1.required_level;
          if (a1.maximum_level) out.max_level = a1.maximum_level;
          if (a1.intelligence !== undefined) out.intelligence = a1.intelligence;
          if (a1.read_time_turns !== undefined) {
            out.time = turnsToHumanDuration(a1.read_time_turns, "m");
          }
          if (a1.fun) out.fun = a1.fun;
          if (a1.chapters) out.chapters = a1.chapters;
          if (Array.isArray(a1.proficiencies)) {
            out.proficiencies = a1.proficiencies.map((p) => {
              const bp = { proficiency: p.id ?? p.proficiency };
              copyMappedFields(p, bp, {
                time_factor: "time_factor",
                fail_factor: "fail_factor",
                include_prereqs: "include_prereqs",
              });
              return bp;
            });
          }
        }
        break;
      case "tool":
        pushSubtype(subtypes, "TOOL");
        if (isPlainObject(a1)) {
          copyMappedFields(a1, out, {
            ammo_types: "tool_ammo",
            charges_per_use: "charges_per_use",
            max_charges: "max_charges",
            initial_charges: "initial_charges",
            charge_factor: "charge_factor",
            turns_per_charge: "turns_per_charge",
            crafting_subtype: "sub",
          });
          if (a1.power_milliwatts !== undefined) {
            out.power_draw = milliwattsToPower(a1.power_milliwatts);
          }
          if (a1.revert_message !== undefined) {
            out.revert_msg = text(a1.revert_message);
          }
        }
        break;
      case "armor":
        pushSubtype(subtypes, "ARMOR");
        if (isPlainObject(a1)) {
          copyMappedFields(a1, out, {
            warmth: "warmth",
            max_worn: "max_worn",
          });
        }
        break;
      case "armor_portion":
        pushSubtype(subtypes, "ARMOR");
        if (isPlainObject(a1)) {
          const ap = {
            covers: a1.covers ?? [],
            encumbrance: a1.encumbrance ?? 0,
            coverage: a1.coverage ?? 0,
          };
          if (isNonEmptyArray(a1.sub_parts)) {
            ap.specifically_covers = a1.sub_parts;
          }
          if (a1.material_thickness) {
            ap.material_thickness = a1.material_thickness;
          }
          if (a1.environmental_protection) {
            ap.environmental_protection = a1.environmental_protection;
          }
          if (isNonEmptyArray(a1.materials)) {
            ap.material = a1.materials;
          }
          armorPortions.push(ap);
        }
        break;
      case "container_pocket":
        pockets.push(normBuilderPocket(a1, "CONTAINER"));
        break;
      case "magazine_pocket":
        pockets.push(normBuilderPocket(a1, "MAGAZINE"));
        break;
      case "magazine_well":
        pockets.push(normBuilderPocket(a1, "MAGAZINE_WELL"));
        break;
      case "file_storage_pocket":
        pockets.push(normBuilderPocket(a1, "E_FILE_STORAGE"));
        break;
      case "ammo_pocket":
        ammoPocket[a1] = a2;
        break;
      case "passive_enchantment":
        pushSubtype(subtypes, "ARTIFACT");
        passiveEnchantments.push({ id: a1 });
        break;
      case "clear_use_actions":
        clearedUseActions = true;
        useActions = [];
        break;
      case "native_use":
        useActions.push(a1);
        break;
      case "deploy_furniture":
        useActions.push({ type: "deploy_furn", furn_type: a1 });
        break;
      case "deploy_appliance":
        useActions.push({ type: "deploy_appliance", base: a1 });
        break;
      case "reveal_map":
        if (isPlainObject(a1)) {
          const ua = { type: "reveal_map", radius: a1.radius };
          if (a1.atlas_jurisdiction) {
            ua.atlas_jurisdiction = a1.atlas_jurisdiction;
          }
          if (a1.message !== undefined) ua.message = text(a1.message);
          if (Array.isArray(a1.terrains)) {
            ua.terrain = a1.terrains.map((t) =>
              t.match && t.match !== "CONTAINS"
                ? { om_terrain: t.id, om_terrain_match_type: t.match }
                : t.id,
            );
          }
          useActions.push(ua);
        }
        break;
      case "capture_creature":
        out.properties = {
          ...(out.properties || {}),
          creature_size_capacity: a1,
        };
        useActions.push("CAPTURE_MONSTER_ACT");
        break;
      case "link_cable":
        if (isPlainObject(a1)) {
          const ua = { type: "link_up" };
          copyMappedFields(a1, ua, {
            cable_length: "cable_length",
            efficiency: "efficiency",
            move_cost: "move_cost",
            targets: "targets",
            can_extend: "can_extend",
            ammo_scale: "ammo_scale",
          });
          if (a1.charge_milliwatts !== undefined) {
            ua.charge_rate = milliwattsToPower(a1.charge_milliwatts);
          }
          if (a1.menu_text !== undefined) ua.menu_text = text(a1.menu_text);
          useActions.push(ua);
        }
        break;
      case "deploy_monster":
        if (isPlainObject(a1)) {
          const ua = { type: "place_monster", monster_id: a1.monster };
          copyMappedFields(a1, ua, {
            place_randomly: "place_randomly",
            is_pet: "is_pet",
            moves: "moves",
            difficulty: "difficulty",
            need_charges: "need_charges",
            skills: "skills",
          });
          if (a1.friendly_message !== undefined) {
            ua.friendly_msg = text(a1.friendly_message);
          }
          if (a1.hostile_message !== undefined) {
            ua.hostile_msg = text(a1.hostile_message);
          }
          useActions.push(ua);
        }
        break;
      case "firestarter":
        if (isPlainObject(a1)) {
          const ua = { type: "firestarter" };
          copyMappedFields(a1, ua, {
            moves: "moves",
            moves_slow: "moves_slow",
            need_sunlight: "need_sunlight",
            qualities_needed: "qualities_needed",
          });
          useActions.push(ua);
        }
        break;
      case "place_trap":
        if (isPlainObject(a1)) {
          const ua = { type: "place_trap", trap: a1.trap };
          copyMappedFields(a1, ua, {
            moves: "moves",
            practice: "practice",
            allow_underwater: "allow_underwater",
            allow_under_player: "allow_under_player",
            needs_solid_neighbor: "needs_solid_neighbor",
            needs_neighbor_terrain: "needs_neighbor_terrain",
            outer_layer_trap: "outer_layer_trap",
          });
          if (a1.message !== undefined) ua.done_message = text(a1.message);
          if (a1.bury_question !== undefined) {
            ua.bury_question = text(a1.bury_question);
          }
          if (isPlainObject(a1.buried)) {
            ua.bury = { trap: a1.buried.trap };
            copyMappedFields(a1.buried, ua.bury, {
              moves: "moves",
              practice: "practice",
            });
            if (a1.buried.message !== undefined) {
              ua.bury.done_message = text(a1.buried.message);
            }
          }
          useActions.push(ua);
        }
        break;
      case "message_on_use":
        if (isPlainObject(a1)) {
          const ua = {
            type: "message",
            message: text(a1.message) ?? "",
          };
          if (a1.menu_text !== undefined) ua.name = text(a1.menu_text);
          useActions.push(ua);
        }
        break;
      case "heal":
        if (isPlainObject(a1)) {
          const ua = { type: "heal", move_cost: a1.move_cost };
          copyMappedFields(a1, ua, {
            limb_power: "limb_power",
            head_power: "head_power",
            torso_power: "torso_power",
            limb_scaling: "limb_scaling",
            head_scaling: "head_scaling",
            torso_scaling: "torso_scaling",
            bandages_power: "bandages_power",
            bandages_scaling: "bandages_scaling",
            disinfectant_power: "disinfectant_power",
            disinfectant_scaling: "disinfectant_scaling",
            bleed: "bleed",
            bite: "bite",
            infect: "infect",
          });
          if (isPlainObject(a1.used_up_item)) {
            ua.used_up_item = { id: a1.used_up_item.id };
            copyMappedFields(a1.used_up_item, ua.used_up_item, {
              quantity: "quantity",
              charges: "charges",
              flags: "flags",
            });
          }
          useActions.push(ua);
        }
        break;
      case "cast_spell":
        if (isPlainObject(a1)) {
          const ua = {
            type: "cast_spell",
            spell_id: a1.spell,
            level: a1.level,
            no_fail: Boolean(a1.no_fail),
          };
          copyMappedFields(a1, ua, {
            need_worn: "need_worn",
            need_wielding: "need_wielding",
            mundane: "mundane",
          });
          useActions.push(ua);
        }
        break;
      case "cast_spell_on_expiry":
        if (isPlainObject(a1)) {
          const ca = {
            type: "cast_spell",
            spell_id: a1.spell,
            level: a1.level,
            no_fail: Boolean(a1.no_fail),
          };
          copyMappedFields(a1, ca, {
            need_worn: "need_worn",
            need_wielding: "need_wielding",
            mundane: "mundane",
          });
          out.countdown_action = ca;
        }
        break;
      case "play_instrument":
        useActions.push({ type: "play_instrument" });
        break;
      case "assemble_ammo_belt":
        useActions.push({ type: "ammobelt", belt: a1 });
        break;
      case "transform_on_use": {
        const ua = normBuilderTransformAction(a1);
        if (ua) useActions.push(ua);
        break;
      }
      case "transform_into":
        if (isPlainObject(a1)) {
          out.transform_into = normStaticTransformation(a1);
        }
        break;
      case "activate_effects":
        if (isPlainObject(a1)) {
          const ua = {
            type: "consume_drug",
            moves: a1.move_cost ?? 100,
          };
          if (a1.message !== undefined) {
            ua.activation_message = text(a1.message);
          }
          if (Array.isArray(a1.effects)) {
            ua.effects = a1.effects.map((e) => {
              const eo = { id: e.id };
              if (e.duration_turns !== undefined) {
                eo.duration = turnsToHumanDuration(e.duration_turns);
              }
              if (e.intensity !== undefined) eo.intensity = e.intensity;
              if (e.permanent !== undefined) eo.permanent = e.permanent;
              return eo;
            });
          }
          if (Array.isArray(a1.damage_over_time)) {
            ua.damage_over_time = a1.damage_over_time.map((d) => ({
              damage_type: d.damage_type,
              duration: turnsToHumanDuration(d.duration_turns ?? 0),
              amount: d.amount ?? 0,
              bodyparts: d.bodyparts ?? [],
            }));
          }
          useActions.push(ua);
        }
        break;
      case "teach_spells":
        // `"learn_spell"` is not in UseFunction union; omit or skip safely
        break;
      case "martial_arts_manual":
        useActions.push("MA_MANUAL");
        break;
      case "on_use": {
        // Represent scripted Lua use handlers with `MessageUseFunction` (`type: "message"`),
        // which is both Ajv-valid (`SupportedTypes["ITEM"]`) and registered in `item_action`s
        // so CCB-GUIDE's `UsageDescription.svelte` displays the exact menu label cleanly.
        const label = text(a2) ?? String(a1 ?? "Activate");
        const msg = text(a3) ?? label;
        useActions.push({ type: "message", name: label, message: msg });
        break;
      }
      case "clear_tick_actions":
        clearedTickActions = true;
        tickActions = [];
        break;
      case "native_on_tick":
        tickActions.push(a1);
        break;
      case "native_on_expiry":
        out.countdown_action = a1;
        break;
      case "transform_on_tick": {
        const ta = normBuilderTransformAction(a1);
        if (ta) tickActions.push(ta);
        break;
      }
      case "sound_on_tick":
        if (isPlainObject(a1)) {
          const ta = {
            type: "sound",
            sound_volume: a1.volume ?? 0,
            sound_type: a1.kind ?? "alarm",
            sound_id: a1.sound_id ?? "misc",
            sound_variant: a1.sound_variant ?? "default",
          };
          if (a1.message !== undefined) ta.sound_message = text(a1.message);
          tickActions.push(ta);
        }
        break;
      case "music_on_tick":
        if (isPlainObject(a1)) {
          const ta = {
            type: "musical_instrument",
            volume: a1.volume,
            fun: a1.fun,
            fun_bonus: a1.fun_bonus ?? 0,
            speed_penalty: a1.speed_penalty ?? 10,
            description_frequency: turnsToHumanDuration(
              a1.description_interval_turns,
            ),
          };
          if (Array.isArray(a1.player_descriptions)) {
            ta.player_descriptions = a1.player_descriptions.map((d) => text(d));
          }
          if (Array.isArray(a1.npc_descriptions)) {
            ta.npc_descriptions = a1.npc_descriptions.map((d) => text(d));
          }
          tickActions.push(ta);
        }
        break;
    }
  }

  // Materials
  if (materials.length > 0) {
    const allOne = materials.every((m) => m.portions === 1);
    out.material = allOne
      ? materials.map((m) => m.id)
      : materials.map((m) => ({ type: m.id, portion: m.portions }));
  }
  if (Object.keys(replaceMaterials).length > 0) {
    out.replace_materials = replaceMaterials;
  }

  // Flags
  if (clearedFlags || !hasCopyFrom) {
    if (flags.length > 0 || (clearedFlags && hasCopyFrom)) {
      out.flags = flags;
    }
  } else if (flags.length > 0) {
    extend.flags = flags;
  }

  // Melee damage
  const hasMeleeEntries = Object.keys(meleeDamage).length > 0;
  if (clearedMelee || hasMeleeEntries) {
    out.melee_damage = meleeDamage;
  }

  // Qualities
  if (qualities.length > 0) {
    if (replaceQualities || !hasCopyFrom) {
      out.qualities = qualities;
    } else {
      extend.qualities = qualities;
    }
  } else if (replaceQualities && hasCopyFrom) {
    out.qualities = [];
  }
  if (qualityAdjustments.length > 0) {
    relative.qualities = qualityAdjustments;
  }

  // Magazine ammo / ammo_pocket / pockets
  const magAmmoKeys = Object.keys(magazineAmmo);
  if (magAmmoKeys.length > 0) {
    pushSubtype(subtypes, "MAGAZINE");
    out.ammo_type = magAmmoKeys;
    const maxCap = Math.max(...Object.values(magazineAmmo));
    out.capacity = magazineCapacity ?? maxCap;
    for (let i = pockets.length - 1; i >= 0; i--) {
      if (pockets[i].pocket_type === "MAGAZINE") pockets.splice(i, 1);
    }
    pockets.push({
      pocket_type: "MAGAZINE",
      ammo_restriction: { ...magazineAmmo },
    });
  } else if (magazineCapacity !== undefined) {
    out.capacity = magazineCapacity;
  }

  if (Object.keys(ammoPocket).length > 0) {
    pockets.push({
      pocket_type: "MAGAZINE",
      rigid: true,
      ammo_restriction: { ...ammoPocket },
    });
  }
  if (pockets.length > 0 || (replacePockets && hasCopyFrom)) {
    out.pocket_data = pockets;
  }

  // Armor portions
  if (armorPortions.length > 0) {
    out.armor = armorPortions;
    if (out.material_thickness === undefined) {
      const thicknesses = armorPortions
        .map((p) => p.material_thickness)
        .filter((t) => typeof t === "number" && t > 0);
      if (
        thicknesses.length === armorPortions.length &&
        thicknesses.every((t) => t === thicknesses[0])
      ) {
        out.material_thickness = thicknesses[0];
      }
    }
  }

  // Comestible vitamins
  if (comestibleVitamins.length > 0) {
    out.vitamins = comestibleVitamins;
  }

  // Passive enchantments
  if (passiveEnchantments.length > 0) {
    out.passive_effects = passiveEnchantments;
  }

  // Faults
  if (faults.length > 0) {
    out.faults = faults;
  }

  // Use & tick actions
  if (useActions.length > 0 || (clearedUseActions && hasCopyFrom)) {
    out.use_action = useActions;
  }
  if (tickActions.length > 0 || (clearedTickActions && hasCopyFrom)) {
    out.tick_action = tickActions;
  }

  if (subtypes.length > 0) {
    out.subtypes = subtypes;
  }

  if (Object.keys(extend).length > 0) out.extend = extend;
  if (Object.keys(del).length > 0) out.delete = del;
  if (Object.keys(relative).length > 0) out.relative = relative;
  if (Object.keys(proportional).length > 0) out.proportional = proportional;

  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 2. ItemGroup -> `type: "item_group"`
// ============================================================================

function normRangeOrScalar(range) {
  if (!Array.isArray(range)) return range;
  if (range.length === 2 && range[0] === range[1]) return range[0];
  return range;
}

function normItemGroupEntry(rawEntry, parentSubtype = "distribution") {
  if (!isPlainObject(rawEntry)) return rawEntry;
  const out = {};
  if (typeof rawEntry.item === "string" && rawEntry.item) {
    out.item = rawEntry.item;
  } else if (typeof rawEntry.group === "string" && rawEntry.group) {
    out.group = rawEntry.group;
  } else if (Array.isArray(rawEntry.collection)) {
    out.collection = rawEntry.collection.map((e) =>
      normItemGroupEntry(e, "collection"),
    );
  } else if (Array.isArray(rawEntry.distribution)) {
    out.distribution = rawEntry.distribution.map((e) =>
      normItemGroupEntry(e, "distribution"),
    );
  }

  if (
    rawEntry.probability !== undefined &&
    (parentSubtype !== "collection" || rawEntry.probability !== 100)
  ) {
    out.prob = rawEntry.probability;
  }

  if (rawEntry.count !== undefined) out.count = normRangeOrScalar(rawEntry.count);
  if (rawEntry.charges !== undefined) {
    out.charges = normRangeOrScalar(rawEntry.charges);
  }
  if (rawEntry.damage !== undefined) {
    out.damage = normRangeOrScalar(rawEntry.damage);
  }
  if (rawEntry.dirt !== undefined) out.dirt = normRangeOrScalar(rawEntry.dirt);

  copyMappedFields(rawEntry, out, {
    variant: "variant",
    sealed: "sealed",
    active: "active",
    event: "event",
    flags: "custom-flags",
    components: "components",
    variables: "variables",
  });

  // Container / wrapper overrides
  if (typeof rawEntry.container === "string") {
    out["container-item"] = rawEntry.container;
  } else if (typeof rawEntry.container_group === "string") {
    out["container-group"] = rawEntry.container_group;
  } else if (typeof rawEntry.wrapper === "string") {
    out["container-item"] = rawEntry.wrapper_variant
      ? { item: rawEntry.wrapper, variant: rawEntry.wrapper_variant }
      : rawEntry.wrapper;
  }

  // Ammo override
  if (isPlainObject(rawEntry.ammo)) {
    if (rawEntry.ammo.item) out["ammo-item"] = rawEntry.ammo.item;
    else if (rawEntry.ammo.group) out["ammo-group"] = rawEntry.ammo.group;
  }

  // Contents override
  if (Array.isArray(rawEntry.contents) && rawEntry.contents.length > 0) {
    const cItems = [];
    const cGroups = [];
    for (const c of rawEntry.contents) {
      if (!isPlainObject(c)) continue;
      if (c.item) cItems.push(c.item);
      else if (c.group) cGroups.push(c.group);
    }
    if (cItems.length === 1) out["contents-item"] = cItems[0];
    else if (cItems.length > 1) out["contents-item"] = cItems;
    if (cGroups.length === 1) out["contents-group"] = cGroups[0];
    else if (cGroups.length > 1) out["contents-group"] = cGroups;
  }

  if (isPlainObject(rawEntry.artifact)) {
    out.artifact = {
      procgen_id: rawEntry.artifact.preset,
      rules: {
        power_level: rawEntry.artifact.power_level,
        max_attributes: rawEntry.artifact.max_attributes,
        ...(rawEntry.artifact.max_negative_power !== undefined
          ? { max_negative_power: rawEntry.artifact.max_negative_power }
          : {}),
        ...(rawEntry.artifact.resonant !== undefined
          ? { resonant: rawEntry.artifact.resonant }
          : {}),
      },
    };
  }

  return out;
}

function normalizeItemGroup(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const subtype = opts.kind === "collection" ? "collection" : "distribution";
  const out = {
    type: "item_group",
    id: opts.id,
    subtype,
  };
  if (opts.with_ammo) out.ammo = opts.with_ammo;
  if (opts.with_magazine) out.magazine = opts.with_magazine;
  if (typeof opts.container === "string") {
    out["container-item"] = opts.container_variant
      ? { item: opts.container, variant: opts.container_variant }
      : opts.container;
  }
  if (opts.overflow && opts.overflow !== "none") {
    out.on_overflow = opts.overflow;
  }
  if (opts.sealed === false) {
    out.sealed = false;
  }

  const entries = [];
  for (const [method, a1, a2, a3] of calls) {
    if (method === "item") {
      const e = { item: a1, prob: a2 ?? 100 };
      if (typeof a3 === "string" && a3) e.variant = a3;
      entries.push(e);
    } else if (method === "group") {
      entries.push({ group: a1, prob: a2 ?? 100 });
    } else if (method === "entry") {
      entries.push(normItemGroupEntry(a1, subtype));
    }
  }
  out.entries = entries;
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 3. ItemCategory -> `type: "ITEM_CATEGORY"`
// ============================================================================

function normalizeItemCategory(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const headerText =
    opts.header !== undefined ? text(opts.header) : opts.id;
  const nounText =
    opts.noun !== undefined ? text(opts.noun, { allowPlural: true }) : headerText;
  const out = {
    type: "ITEM_CATEGORY",
    id: opts.id,
    name_header: headerText,
    name_noun: nounText,
    sort_rank: opts.sort_rank ?? 0,
  };
  if (opts.spawn_rate !== undefined && opts.spawn_rate !== 1) {
    out.spawn_rate = opts.spawn_rate;
  }
  if (opts.zone) {
    out.zone = opts.zone;
  }
  const priorityZones = [];
  for (const [method, zone, flags, filthy] of calls) {
    if (method === "priority_zone") {
      const pz = { id: zone };
      if (filthy) pz.filthy = true;
      if (isNonEmptyArray(flags)) pz.flags = flags;
      priorityZones.push(pz);
    }
  }
  if (priorityZones.length > 0) {
    out.priority_zones = priorityZones;
  }
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 4. ItemMigration / Migration -> `type: "MIGRATION"`
// ============================================================================

function normalizeItemMigration(rec) {
  const { opts } = extractOptsAndCalls(rec);
  if (rec.kind === "Migration") {
    // Non-item `Migration` records (`kind: "oter" | "effect" | "terrain" | ...`)
    // belong to other domain normalizers — return `null` so they are routed on.
    if (opts.kind && opts.kind !== "item") {
      return null;
    }
    const id = opts.id ?? opts.from;
    const replace = opts.replace ?? opts.to;
    if (!id || !replace) {
      return opts.kind === "item" ? [] : null;
    }
    return {
      type: "MIGRATION",
      id,
      replace,
      __filename: formatFilename(rec),
    };
  }

  const id = opts.from ?? opts.id;
  const replace = opts.to ?? opts.replace;
  if (!id || !replace) return [];

  const out = {
    type: "MIGRATION",
    id,
    replace,
  };
  copyMappedFields(opts, out, {
    variant: "variant",
    from_variant: "from_variant",
    charges: "charges",
    sealed: "sealed",
    reset_item_vars: "reset_item_vars",
    flags: "flags",
    contents: "contents",
  });
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 5. ItemAction -> `type: "item_action"`
// ============================================================================

function normalizeItemAction(rec) {
  const { opts } = extractOptsAndCalls(rec);
  const out = {
    type: "item_action",
    id: opts.id,
  };
  if (opts.name !== undefined) {
    out.name = text(opts.name);
  }
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 6. AmmunitionType -> `type: "ammunition_type"`
// ============================================================================

function normalizeAmmunitionType(rec) {
  const { opts } = extractOptsAndCalls(rec);
  const out = {
    type: "ammunition_type",
    id: opts.id,
    name: text(opts.name) ?? opts.id ?? "",
    default: opts.default_item ?? opts.default ?? "",
    __filename: formatFilename(rec),
  };
  return out;
}

// ============================================================================
// 7. AmmoEffect -> `type: "ammo_effect"`
// ============================================================================

function normalizeAmmoEffect(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = {
    type: "ammo_effect",
    id: opts.id,
  };
  if (opts.trigger_chance !== undefined && opts.trigger_chance !== 100) {
    out.trigger_chance = opts.trigger_chance;
  }

  const aoe = [];
  const trail = [];
  const onHit = [];
  const aoeEffects = [];
  const spells = [];
  let explosion = null;
  let shrapnel = null;

  for (const [method, a1, a2] of calls) {
    switch (method) {
      case "field_burst":
        if (isPlainObject(a1)) {
          const fb = { field_type: a1.field };
          copyMappedFields(a1, fb, {
            intensity_min: "intensity_min",
            intensity_max: "intensity_max",
            radius: "radius",
            height: "radius_z",
            chance: "chance",
            footprint: "size",
            passable_only: "check_passable",
          });
          if (fb.intensity_min !== undefined && fb.intensity_max === undefined) {
            fb.intensity_max = fb.intensity_min;
          }
          aoe.push(fb);
        }
        break;
      case "trail":
        if (isPlainObject(a1)) {
          const tr = { field_type: a1.field };
          copyMappedFields(a1, tr, {
            intensity_min: "intensity_min",
            intensity_max: "intensity_max",
            chance: "chance",
          });
          if (tr.intensity_min !== undefined && tr.intensity_max === undefined) {
            tr.intensity_max = tr.intensity_min;
          }
          trail.push(tr);
        }
        break;
      case "on_hit":
        if (isPlainObject(a1)) {
          const oh = {
            effect: a1.effect,
            duration: turnsToHumanDuration(a1.duration_turns ?? 1),
          };
          if (a1.intensity !== undefined) oh.intensity = a1.intensity;
          if (a1.touch_skin !== undefined) oh.need_touch_skin = a1.touch_skin;
          onHit.push(oh);
        }
        break;
      case "area_effect":
        if (isPlainObject(a1)) {
          const ae = {
            effect: a1.effect,
            duration: turnsToHumanDuration(a1.duration_turns ?? 1),
          };
          copyMappedFields(a1, ae, {
            intensity_min: "intensity_min",
            intensity_max: "intensity_max",
            chance: "chance",
            radius: "radius",
            all_body_parts: "all_bp",
          });
          if (a1.hits_min !== undefined || a1.hits_max !== undefined) {
            const lo = a1.hits_min ?? 1;
            const hi = a1.hits_max ?? lo;
            ae.hits_amount = [lo, hi];
          }
          aoeEffects.push(ae);
        }
        break;
      case "explosion":
        if (isPlainObject(a1)) {
          explosion = {
            power: a1.power ?? 0,
            distance_factor: a1.distance_factor ?? 0.8,
            fire: Boolean(a1.fire),
          };
          if (a1.max_noise !== undefined) explosion.max_noise = a1.max_noise;
          if (a1.light) explosion.light_effect = a1.light;
        }
        break;
      case "shrapnel":
        if (isPlainObject(a1)) {
          shrapnel = {
            casing_mass: a1.casing_mass ?? 0,
            fragment_mass: a1.fragment_mass ?? 0.005,
            recovery: a1.recovery ?? 0,
            drop: a1.drop ?? "null",
          };
        }
        break;
      case "flashbang":
        out.do_flashbang = true;
        break;
      case "emp":
        out.do_emp_blast = true;
        break;
      case "foamcrete":
        out.foamcrete_build = true;
        break;
      case "spell": {
        const sp = { id: a1 };
        if (isPlainObject(a2)) {
          if (a2.level !== undefined) sp.min_level = a2.level;
          if (a2.self !== undefined) sp.hit_self = a2.self;
        }
        spells.push(sp);
        break;
      }
      case "cast_spells_on_miss":
        out.always_cast_spell = a1 ?? true;
        break;
    }
  }

  if (aoe.length > 0) out.aoe = aoe;
  if (trail.length > 0) out.trail = trail;
  if (onHit.length > 0) out.on_hit_effects = onHit;
  if (aoeEffects.length > 0) out.aoe_effects = aoeEffects;
  if (explosion) {
    if (shrapnel) explosion.shrapnel = shrapnel;
    out.explosion = explosion;
  }
  if (spells.length > 0) out.spell_data = spells;

  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 8. WeaponCategory -> `type: "weapon_category"`
// ============================================================================

function normalizeWeaponCategory(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = {
    type: "weapon_category",
    id: opts.id,
    name: text(opts.name) ?? opts.id ?? "",
  };
  const profs = [];
  for (const [method, a1] of calls) {
    if (method === "proficiency" && a1) profs.push(a1);
  }
  if (profs.length > 0) out.proficiencies = profs;
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 9. JsonFlag -> `type: "json_flag"`
// ============================================================================

function normalizeJsonFlag(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = {
    type: "json_flag",
    id: opts.id,
  };
  if (opts.info !== undefined) out.info = plainStr(opts.info);
  if (opts.restriction !== undefined) out.restriction = text(opts.restriction);
  if (opts.name !== undefined) out.name = text(opts.name);
  if (opts.item_prefix !== undefined) out.item_prefix = text(opts.item_prefix);
  if (opts.item_suffix !== undefined) out.item_suffix = text(opts.item_suffix);
  copyMappedFields(opts, out, {
    requires_flag: "requires_flag",
    taste_modifier: "taste_mod",
    inherit: "inherit",
    craft_inherit: "craft_inherit",
  });
  const conflicts = [];
  for (const [method, a1] of calls) {
    if (method === "conflicts_with" && a1 && !conflicts.includes(a1)) {
      conflicts.push(a1);
    }
  }
  if (conflicts.length > 0) out.conflicts = conflicts;
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 10. ToolQuality -> `type: "tool_quality"`
// ============================================================================

function normalizeToolQuality(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = {
    type: "tool_quality",
    id: opts.id,
    name: text(opts.name) ?? opts.id ?? "",
  };
  const byLevel = new Map();
  for (const [method, level, actionId] of calls) {
    if (method === "usage") {
      if (!byLevel.has(level)) byLevel.set(level, []);
      byLevel.get(level).push(actionId);
    }
  }
  if (byLevel.size > 0) {
    out.usages = [...byLevel.entries()];
  }
  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 11. Material -> `type: "material"`
// ============================================================================

function normalizeMaterial(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = { type: "material" };
  applyCommonInheritance(opts, out);
  const hasCopyFrom = Boolean(out["copy-from"]);

  if (opts.name !== undefined) {
    out.name = text(opts.name);
  } else if (!hasCopyFrom && typeof opts.id === "string") {
    out.name = opts.id;
  }

  copyMappedFields(opts, out, {
    density: "density",
    chip_resistance: "chip_resist",
    wind_resistance: "wind_resist",
    repair_difficulty: "repair_difficulty",
    sheet_thickness: "sheet_thickness",
    specific_heat_liquid: "specific_heat_liquid",
    specific_heat_solid: "specific_heat_solid",
    latent_heat: "latent_heat",
    freezing_point: "freezing_point",
    salvaged_into: "salvaged_into",
    rotting: "rotting",
    soft: "soft",
    uncomfortable: "uncomfortable",
    conductive: "conductive",
    edible: "edible",
    reinforces: "reinforces",
  });

  if (!hasCopyFrom) {
    if (out.density === undefined) out.density = 1;
    if (out.chip_resist === undefined) out.chip_resist = 0;
  }

  if (opts.breathability !== undefined) {
    if (typeof opts.breathability === "number") {
      out.breathability =
        BREATHABILITY_BY_ENUM[opts.breathability] ?? "IMPERMEABLE";
    } else if (typeof opts.breathability === "string") {
      out.breathability = opts.breathability;
    }
  }

  // Note: CCB-GUIDE's `Material` schema & `Material.svelte` require `repaired_with`
  // to be a single item ID string (`<ThingLink type="item" id={item.repaired_with} />`).
  if (typeof opts.repaired_with === "string") {
    out.repaired_with = opts.repaired_with;
  } else if (isNonEmptyArray(opts.repaired_with)) {
    out.repaired_with = opts.repaired_with[0];
  }

  if (opts.repaired_with_name !== undefined) {
    out.repaired_with_name = text(opts.repaired_with_name);
  }
  if (opts.bash_damage_verb !== undefined) {
    out.bash_dmg_verb = text(opts.bash_damage_verb);
  }
  if (opts.cut_damage_verb !== undefined) {
    out.cut_dmg_verb = text(opts.cut_damage_verb);
  }

  const resist = {};
  const vitamins = [];
  const dmgAdj = [];
  const burnData = [];
  const burnProducts = [];
  let fuelData = null;
  let fuelExplosion = null;

  for (const [method, a1, a2, a3, a4, a5, a6] of calls) {
    switch (method) {
      case "resistance":
        resist[a1] = a2;
        break;
      case "vitamin":
        vitamins.push([a1, a2]);
        break;
      case "damage_adjective":
        if (typeof a1 === "number" && a1 >= 1) {
          dmgAdj[a1 - 1] = text(a2);
        }
        break;
      case "burn":
        if (typeof a1 === "number" && a1 >= 1) {
          const bd = {};
          if (a2) bd.immune = true;
          if (a3) bd.volume_per_turn = mlToVolume(a3);
          if (a4 !== undefined) bd.fuel = a4;
          if (a5 !== undefined) bd.smoke = a5;
          if (a6 !== undefined) bd.burn = a6;
          burnData[a1 - 1] = bd;
        }
        break;
      case "burn_product":
        burnProducts.push([a1, a2]);
        break;
      case "fuel":
        fuelData = { energy: `${a1} kJ` };
        if (a2 && a2 !== "t_null") fuelData.pump_terrain = a2;
        if (a3) fuelData.is_perpetual_fuel = true;
        break;
      case "fuel_explosion":
        fuelExplosion = {
          chance_hot: a1,
          chance_cold: a2,
          factor: a3,
          fiery: Boolean(a4),
          size_factor: a5,
        };
        break;
    }
  }

  if (Object.keys(resist).length > 0) out.resist = resist;
  if (vitamins.length > 0) {
    out.vitamins = vitamins;
    if (out.edible === undefined) out.edible = true;
  }
  if (dmgAdj.length > 0) {
    out.dmg_adj = Array.from(dmgAdj, (v) => v ?? "");
  }
  if (burnData.length > 0) {
    out.burn_data = Array.from(burnData, (v) => v ?? {});
  }
  if (burnProducts.length > 0) out.burn_products = burnProducts;
  if (fuelData) {
    if (fuelExplosion) fuelData.explosion_data = fuelExplosion;
    out.fuel_data = fuelData;
  }

  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 12. Vitamin -> `type: "vitamin"`
// ============================================================================

function normalizeVitamin(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = {
    type: "vitamin",
    id: opts.id,
    vit_type: opts.kind ?? opts.vit_type ?? "vitamin",
    name: text(opts.name, { allowPlural: true }) ?? opts.id ?? "",
    min: opts.minimum ?? opts.min ?? 0,
    max: opts.maximum ?? opts.max ?? 0,
    rate: turnsToHumanDuration(opts.rate_turns ?? 1, "m"),
  };
  if (opts.deficiency) out.deficiency = opts.deficiency;
  if (opts.excess) out.excess = opts.excess;

  const disease = [];
  const diseaseExcess = [];
  const decaysInto = [];
  const flags = [];

  for (const [method, a1, a2] of calls) {
    switch (method) {
      case "weight_micrograms":
        out.weight_per_unit = microgramsToMass(a1);
        break;
      case "deficiency_range":
        disease.push([a1, a2]);
        break;
      case "excess_range":
        diseaseExcess.push([a1, a2]);
        break;
      case "decays_into":
        decaysInto.push([a1, a2]);
        break;
      case "flag":
        if (a1 && !flags.includes(a1)) flags.push(a1);
        break;
    }
  }

  if (disease.length > 0) out.disease = disease;
  if (diseaseExcess.length > 0) out.disease_excess = diseaseExcess;
  if (decaysInto.length > 0) out.decays_into = decaysInto;
  if (flags.length > 0) out.flags = flags;

  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// 13. Fault (`define_fault`), FaultGroup (`FaultGroup`), FaultFix (`define_fault_fix`)
// ============================================================================

function normFaultModifiers(entries) {
  if (!Array.isArray(entries)) return undefined;
  return entries.map((e) => {
    const m = { damage_id: e.damage_type ?? e.damage_id };
    copyMappedFields(e, m, { add: "add", multiply: "multiply" });
    return m;
  });
}

function normalizeFault(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = { type: "fault" };
  applyCommonInheritance(opts, out);

  for (const tf of [
    "name",
    "description",
    "message",
    "item_prefix",
    "item_suffix",
  ]) {
    if (opts[tf] !== undefined) out[tf] = text(opts[tf]);
  }
  copyMappedFields(opts, out, {
    fault_type: "fault_type",
    severity: "severity",
    color: "color",
    flags: "flags",
    blocks: "block_faults",
    degradation_mod: "degradation_mod",
    instant_damage: "instant_damage",
    encumbrance_add: "encumbrance_add",
    vehicle_move_penalty_mod: "vehicle_move_penalty_mod",
    price_modifier: "price_modifier",
    encumbrance_mult: "encumbrance_mult",
    contact_area_mod: "contact_area_mod",
    rolling_resistance_mod: "rolling_resistance_mod",
    affected_by_degradation: "affected_by_degradation",
  });
  if (Array.isArray(opts.melee_damage)) {
    out.melee_damage_mod = normFaultModifiers(opts.melee_damage);
  }
  if (Array.isArray(opts.armor)) {
    out.armor_mod = normFaultModifiers(opts.armor);
  }

  for (const [method, a1] of calls) {
    if (method === "flag" && a1) {
      out.flags = out.flags ?? [];
      if (!out.flags.includes(a1)) out.flags.push(a1);
    } else if (method === "block_fault" && a1) {
      out.block_faults = out.block_faults ?? [];
      if (!out.block_faults.includes(a1)) out.block_faults.push(a1);
    }
  }

  if (!out["copy-from"]) {
    if (out.name === undefined) out.name = out.id ?? "";
    if (out.description === undefined) out.description = "";
  }

  out.__filename = formatFilename(rec);
  return out;
}

function normalizeFaultGroup(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const group = [];
  for (const [method, faultId, weight] of calls) {
    if (method === "fault" && faultId) {
      const entry = { fault: faultId };
      if (weight !== undefined) entry.weight = weight;
      group.push(entry);
    }
  }
  return {
    type: "fault_group",
    id: opts.id,
    group,
    __filename: formatFilename(rec),
  };
}

function normFaultFixRequirement(entry) {
  if (Array.isArray(entry)) return entry;
  if (!isPlainObject(entry)) return entry;
  if (typeof entry.id === "string") {
    return [entry.id, entry.count ?? 1];
  }
  const out = {};
  for (const field of ["components", "tools", "qualities"]) {
    if (Array.isArray(entry[field])) {
      out[field] = entry[field];
    }
  }
  return out;
}

function normalizeFaultFix(rec) {
  const { opts, calls } = extractOptsAndCalls(rec);
  const out = { type: "fault_fix" };
  applyCommonInheritance(opts, out);

  if (opts.name !== undefined) out.name = text(opts.name);
  if (opts.success_message !== undefined) {
    out.success_msg = text(opts.success_message);
  }
  copyMappedFields(opts, out, {
    duration: "time",
    time: "time",
    removes: "faults_removed",
    adds: "faults_added",
    mod_damage: "mod_damage",
    mod_degradation: "mod_degradation",
  });
  for (const [luaKey, jsonKey] of [
    ["skills", "skills"],
    ["proficiency_time_factors", "time_save_profs"],
    ["flag_time_factors", "time_save_flags"],
    ["multiply_variables", "adjust_variables_multiply"],
    ["set_variables", "set_variables"],
  ]) {
    if (opts[luaKey] !== undefined && opts[luaKey] !== null) {
      out[jsonKey] = asKeyedObject(opts[luaKey]);
    }
  }
  if (Array.isArray(opts.requirements)) {
    out.requirements = opts.requirements.map(normFaultFixRequirement);
  }

  for (const [method, a1, a2] of calls) {
    if (method === "requires_skill" && a1) {
      out.skills = out.skills ?? {};
      out.skills[a1] = a2;
    } else if (method === "removes_fault" && a1) {
      out.faults_removed = out.faults_removed ?? [];
      out.faults_removed.push(a1);
    } else if (method === "adds_fault" && a1) {
      out.faults_added = out.faults_added ?? [];
      out.faults_added.push(a1);
    }
  }

  if (!out["copy-from"]) {
    if (out.name === undefined) out.name = out.id ?? "";
    if (out.time === undefined) out.time = "0 s";
    if (out.faults_removed === undefined) out.faults_removed = [];
  }

  out.__filename = formatFilename(rec);
  return out;
}

// ============================================================================
// Top-level Domain Dispatcher
// ============================================================================

export function normalizeDomainRecord(rec) {
  if (!isPlainObject(rec)) return null;
  const { op, kind } = rec;

  let res = null;

  // 1. Items
  if (op === "define_item") {
    res = normalizeDefineItem(rec);
  } else if (
    kind === "Item" ||
    kind === "upsert_item" ||
    kind === "edit_item" ||
    op === "upsert_item" ||
    op === "edit_item"
  ) {
    res = normalizeBuilderItem(rec);
  }
  // 2. ItemGroup
  else if (
    kind === "ItemGroup" ||
    kind === "upsert_item_group" ||
    kind === "extend_item_group" ||
    kind === "edit_item_group" ||
    op === "upsert_item_group" ||
    op === "extend_item_group"
  ) {
    res = normalizeItemGroup(rec);
  }
  // 3. ItemCategory
  else if (kind === "ItemCategory" || kind === "edit_item_category") {
    res = normalizeItemCategory(rec);
  }
  // 4. ItemMigration / Migration (item-only)
  else if (kind === "ItemMigration" || kind === "Migration") {
    res = normalizeItemMigration(rec);
    if (res === null) return null;
  }
  // 5. ItemAction
  else if (op === "define_item_action" || kind === "ItemAction") {
    res = normalizeItemAction(rec);
  }
  // 6. AmmunitionType
  else if (
    op === "define_ammunition_type" ||
    op === "upsert_ammunition_type" ||
    kind === "AmmunitionType" ||
    kind === "upsert_ammunition_type" ||
    kind === "edit_ammunition_type"
  ) {
    res = normalizeAmmunitionType(rec);
  }
  // 7. AmmoEffect
  else if (kind === "AmmoEffect" || kind === "edit_ammo_effect") {
    res = normalizeAmmoEffect(rec);
  }
  // 8. WeaponCategory
  else if (kind === "WeaponCategory" || kind === "edit_weapon_category") {
    res = normalizeWeaponCategory(rec);
  }
  // 9. JsonFlag
  else if (
    kind === "JsonFlag" ||
    kind === "upsert_json_flag" ||
    kind === "edit_json_flag" ||
    op === "upsert_json_flag"
  ) {
    res = normalizeJsonFlag(rec);
  }
  // 10. ToolQuality
  else if (kind === "ToolQuality" || kind === "edit_tool_quality") {
    res = normalizeToolQuality(rec);
  }
  // 11. Material
  else if (kind === "Material" || kind === "edit_material") {
    res = normalizeMaterial(rec);
  }
  // 12. Vitamin
  else if (kind === "Vitamin" || kind === "edit_vitamin") {
    res = normalizeVitamin(rec);
  }
  // 13. Fault / FaultGroup / FaultFix
  else if (op === "define_fault" || kind === "Fault") {
    res = normalizeFault(rec);
  } else if (kind === "FaultGroup" || kind === "edit_fault_group") {
    res = normalizeFaultGroup(rec);
  } else if (op === "define_fault_fix" || kind === "FaultFix") {
    res = normalizeFaultFix(rec);
  } else {
    return null;
  }

  return deepFinalize(res);
}

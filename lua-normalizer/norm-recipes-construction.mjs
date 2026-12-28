import {
  isPlainObject,
  normText,
  formatFilename,
} from "./helpers.mjs";

const VALID_ACTIVITY_LEVELS = new Set([
  "SLEEP_EXERCISE",
  "NO_EXERCISE",
  "LIGHT_EXERCISE",
  "MODERATE_EXERCISE",
  "BRISK_EXERCISE",
  "ACTIVE_EXERCISE",
  "EXTRA_EXERCISE",
  "fake",
]);

const ACTIVITY_NUMERIC_VALUES = {
  SLEEP_EXERCISE: 0.85,
  NO_EXERCISE: 1.0,
  LIGHT_EXERCISE: 2.0,
  fake: 4.0,
  MODERATE_EXERCISE: 4.0,
  BRISK_EXERCISE: 6.0,
  ACTIVE_EXERCISE: 8.0,
  EXTRA_EXERCISE: 10.0,
};

const STAT_KEY_MAP = {
  strength: "str",
  str: "str",
  dexterity: "dex",
  dex: "dex",
  intelligence: "int",
  int: "int",
  perception: "per",
  per: "per",
};

// Stateful registries for Requirement merging (`merge_requirement`) and `edit_*` calls.
const requirementsById = new Map();
const recipesById = new Map();
const constructionsById = new Map();
const constructionGroupsById = new Map();
const constructionCategoriesById = new Map();
const recipeCategoriesById = new Map();

export function resetDomainState() {
  requirementsById.clear();
  recipesById.clear();
  constructionsById.clear();
  constructionGroupsById.clear();
  constructionCategoriesById.clear();
  recipeCategoriesById.clear();
}

/**
 * Normalize a text value that MUST be a plain `string` in CCB-GUIDE's schema
 * (e.g. `Construction.pre_note`, `Construction.explain_failure`, `book_learn` `recipe_name`).
 */
function normPlainString(val) {
  if (val == null) return undefined;
  const t = normText(val);
  if (typeof t === "string") return t;
  if (isPlainObject(t)) {
    return t.str ?? t.str_sp ?? "";
  }
  return String(t);
}

/**
 * Convert seconds (or turns, 1 turn = 1 s) into a human-readable CDDA duration string.
 */
function formatSecondsDuration(totalSeconds) {
  if (typeof totalSeconds === "string") return totalSeconds;
  if (typeof totalSeconds !== "number" || !Number.isFinite(totalSeconds)) {
    return undefined;
  }
  if (totalSeconds === 0) return "0 s";
  const sign = totalSeconds < 0 ? "-" : "";
  let sec = Math.round(Math.abs(totalSeconds));
  if (sec === 0) return "0 s";

  const days = Math.floor(sec / 86400);
  sec -= days * 86400;
  const hours = Math.floor(sec / 3600);
  sec -= hours * 3600;
  const minutes = Math.floor(sec / 60);
  sec -= minutes * 60;

  const parts = [];
  if (days > 0) parts.push(`${days} d`);
  if (hours > 0) parts.push(`${hours} h`);
  if (minutes > 0) parts.push(`${minutes} m`);
  if (sec > 0) parts.push(`${sec} s`);
  return sign + parts.join(" ");
}

/**
 * Convert moves (100 moves = 1 s) or duration string into a CDDA duration value.
 */
function formatMovesDuration(moves) {
  if (typeof moves === "string") return moves;
  if (typeof moves !== "number" || !Number.isFinite(moves)) return undefined;
  if (moves === 0) return "0 s";
  if (moves % 100 !== 0) return moves;
  return formatSecondsDuration(moves / 100);
}

/**
 * Convert numeric or string exertion level to a valid `Recipe["activity_level"]` string.
 */
function normActivityLevel(val) {
  if (val == null) return undefined;
  if (typeof val === "string") {
    if (VALID_ACTIVITY_LEVELS.has(val)) return val;
    const upper = val.toUpperCase();
    if (VALID_ACTIVITY_LEVELS.has(upper)) return upper;
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return normActivityLevel(parsed);
    return undefined;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    if (val <= 0.925) return "SLEEP_EXERCISE";
    if (val < 2.0) return "NO_EXERCISE";
    if (val < 4.0) return "LIGHT_EXERCISE";
    if (val < 6.0) return "MODERATE_EXERCISE";
    if (val < 8.0) return "BRISK_EXERCISE";
    if (val < 10.0) return "ACTIVE_EXERCISE";
    return "EXTRA_EXERCISE";
  }
  return undefined;
}

function activityToNumber(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val in ACTIVITY_NUMERIC_VALUES) {
    return ACTIVITY_NUMERIC_VALUES[val];
  }
  return 1.0;
}

/**
 * Format a single component choice into CDDA `ItemComponent` tuple:
 * `[id, count]` or `[id, count, "LIST" | "NO_RECOVER"]`.
 */
function formatComponentChoice(id, count = 1, isRequirement = false, recoverable = true) {
  if (typeof id !== "string" || !id) return null;
  const qty = typeof count === "number" ? count : 1;
  if (isRequirement === true) {
    return [id, qty, "LIST"];
  }
  if (recoverable === false) {
    return [id, qty, "NO_RECOVER"];
  }
  return [id, qty];
}

function normComponentAlternatives(choices) {
  if (!Array.isArray(choices)) return null;
  const out = [];
  for (const ch of choices) {
    if (Array.isArray(ch)) {
      const [id, count = 1, flag] = ch;
      if (flag === "LIST") out.push([id, count, "LIST"]);
      else if (flag === "NO_RECOVER") out.push([id, count, "NO_RECOVER"]);
      else out.push([id, count]);
    } else if (isPlainObject(ch)) {
      const formatted = formatComponentChoice(
        ch.id,
        ch.count ?? 1,
        ch.requirement === true,
        ch.recoverable !== false,
      );
      if (formatted) out.push(formatted);
    } else if (typeof ch === "string") {
      out.push([ch, 1]);
    }
  }
  return out.length > 0 ? out : null;
}

/**
 * Format a single tool choice into CDDA `ToolComponent` tuple:
 * - requirement (`LIST`): `[id, positiveMultiplier, "LIST"]`
 * - consuming charges: `[id, positiveCharges]`
 * - non-consuming instance count: `[id, -positiveCount]`
 */
function formatToolChoice(id, { count, charges, requirement = false } = {}) {
  if (typeof id !== "string" || !id) return null;
  if (requirement === true) {
    const mult = charges ?? count ?? 1;
    return [id, Math.abs(mult), "LIST"];
  }
  if (charges !== undefined && charges !== null) {
    return [id, charges];
  }
  const inst = count ?? 1;
  return [id, inst > 0 ? -inst : inst];
}

function normToolAlternatives(choices) {
  if (!Array.isArray(choices)) return null;
  const out = [];
  for (const ch of choices) {
    if (typeof ch === "string") {
      out.push(ch);
    } else if (Array.isArray(ch)) {
      const [id, count = -1, flag] = ch;
      if (flag === "LIST") out.push([id, Math.abs(count), "LIST"]);
      else out.push([id, count]);
    } else if (isPlainObject(ch)) {
      const formatted = formatToolChoice(ch.id, {
        count: ch.count,
        charges: ch.charges,
        requirement: ch.requirement === true,
      });
      if (formatted) out.push(formatted);
    }
  }
  return out.length > 0 ? out : null;
}

/**
 * Format a single quality requirement `{ id, level?, amount? }`.
 */
function formatQualityChoice(id, level = 1, countOrAmount = 1) {
  if (typeof id !== "string" || !id) return null;
  const q = { id };
  if (level !== undefined && level !== null) q.level = level;
  if (
    countOrAmount !== undefined &&
    countOrAmount !== null &&
    countOrAmount > 1
  ) {
    q.amount = countOrAmount;
  }
  return q;
}

function normQualityAlternatives(choices) {
  if (!Array.isArray(choices)) {
    if (isPlainObject(choices) && typeof choices.id === "string") {
      return formatQualityChoice(
        choices.id,
        choices.level ?? 1,
        choices.amount ?? choices.count ?? 1,
      );
    }
    return null;
  }
  const out = [];
  for (const ch of choices) {
    if (isPlainObject(ch) && typeof ch.id === "string") {
      const q = formatQualityChoice(
        ch.id,
        ch.level ?? 1,
        ch.amount ?? ch.count ?? 1,
      );
      if (q) out.push(q);
    }
  }
  if (out.length === 0) return null;
  if (out.length === 1) return out[0];
  return out;
}

function normProficiencyEntry(profId, options) {
  if (typeof profId !== "string" || !profId) return null;
  const entry = { proficiency: profId };
  if (isPlainObject(options)) {
    if (options.required !== undefined) entry.required = Boolean(options.required);
    if (options.time_multiplier !== undefined) {
      entry.time_multiplier = options.time_multiplier;
    }
    if (options.skill_penalty !== undefined) {
      entry.skill_penalty = options.skill_penalty;
    }
    if (options.learning_time_multiplier !== undefined) {
      entry.learning_time_multiplier = options.learning_time_multiplier;
    }
    if (options.max_experience_turns !== undefined) {
      entry.max_experience = formatSecondsDuration(options.max_experience_turns);
    } else if (options.max_experience !== undefined) {
      entry.max_experience = options.max_experience;
    }
    if (options.fail_multiplier !== undefined) {
      entry.fail_multiplier = options.fail_multiplier;
    }
  }
  return entry;
}

/**
 * Consolidate step tool groups using native `requirement_data` consolidation semantics:
 * identical tool alternative sets merge non-consuming counts via `Math.min` (staying `-1`)
 * and sum positive charge/LIST counts.
 */
function consolidateToolGroups(groups) {
  const result = [];
  const keyToIndex = new Map();

  for (const group of groups) {
    if (!Array.isArray(group) || group.length === 0) continue;
    const cloned = group.map((ch) => (Array.isArray(ch) ? [...ch] : ch));
    const canKey = cloned.every((ch) => Array.isArray(ch));
    if (!canKey) {
      result.push(cloned);
      continue;
    }
    const key = cloned
      .map((ch) => `${ch[0]}:${ch[2] === "LIST" ? "L" : ch[1] < 0 ? "N" : "P"}`)
      .join("|");
    if (keyToIndex.has(key)) {
      const target = result[keyToIndex.get(key)];
      for (let i = 0; i < target.length; i++) {
        const prev = target[i][1];
        const curr = cloned[i][1];
        if (target[i][2] === "LIST") {
          target[i][1] = prev + curr;
        } else if (prev < 0 && curr < 0) {
          target[i][1] = Math.min(prev, curr);
        } else if (prev > 0 && curr > 0) {
          target[i][1] = prev + curr;
        }
      }
    } else {
      keyToIndex.set(key, result.length);
      result.push(cloned);
    }
  }
  return result;
}

/**
 * Consolidate step quality requirements so single-tool quality checks on the same
 * quality ID keep the highest required level instead of duplicating across steps.
 */
function consolidateQualityGroups(groups) {
  const result = [];
  const singleById = new Map();
  const multiSeen = new Set();

  for (const q of groups) {
    if (!q) continue;
    if (!Array.isArray(q)) {
      const amount = q.amount ?? 1;
      if (amount === 1) {
        if (singleById.has(q.id)) {
          const existing = result[singleById.get(q.id)];
          existing.level = Math.max(existing.level ?? 1, q.level ?? 1);
        } else {
          singleById.set(q.id, result.length);
          result.push({ ...q });
        }
      } else {
        const sig = JSON.stringify(q);
        if (!multiSeen.has(sig)) {
          multiSeen.add(sig);
          result.push({ ...q });
        }
      }
    } else {
      const sig = JSON.stringify(q);
      if (!multiSeen.has(sig)) {
        multiSeen.add(sig);
        result.push(q.map((item) => ({ ...item })));
      }
    }
  }
  return result;
}

/**
 * Aggregate per-step proficiencies following C++ `recipe::finalize_step_proficiencies`
 * (`merge_aggregate_proficiency` in `src/domains/crafting/recipe_finalize.cpp`).
 */
function aggregateStepProficiencies(rawSteps) {
  const order = [];
  const byId = new Map();

  for (const step of rawSteps) {
    for (const p of step.proficiencies ?? []) {
      const id = p.id ?? p.proficiency;
      if (!id) continue;
      if (!byId.has(id)) {
        order.push(id);
        byId.set(id, {
          id,
          required: Boolean(p.required),
          allHaveTime: p.time_multiplier !== undefined,
          maxTime: p.time_multiplier,
          allHavePenalty: p.skill_penalty !== undefined,
          maxPenalty: p.skill_penalty,
          hasLearning: p.learning_time_multiplier !== undefined,
          maxLearning: p.learning_time_multiplier ?? 1,
          allHaveMaxExp: p.max_experience_turns !== undefined || p.max_experience !== undefined,
          maxExpTurns: p.max_experience_turns,
          maxExpRaw: p.max_experience,
        });
      } else {
        const st = byId.get(id);
        if (p.required) {
          st.required = true;
        }
        if (p.time_multiplier === undefined) {
          st.allHaveTime = false;
        } else {
          st.maxTime =
            st.maxTime === undefined
              ? p.time_multiplier
              : Math.max(st.maxTime, p.time_multiplier);
        }
        if (p.skill_penalty === undefined) {
          st.allHavePenalty = false;
        } else {
          st.maxPenalty =
            st.maxPenalty === undefined
              ? p.skill_penalty
              : Math.max(st.maxPenalty, p.skill_penalty);
        }
        if (p.learning_time_multiplier !== undefined) {
          st.hasLearning = true;
          st.maxLearning = Math.max(st.maxLearning, p.learning_time_multiplier);
        }
        if (p.max_experience_turns === undefined && p.max_experience === undefined) {
          st.allHaveMaxExp = false;
        } else if (
          st.maxExpTurns !== undefined &&
          p.max_experience_turns !== undefined
        ) {
          st.maxExpTurns = Math.max(st.maxExpTurns, p.max_experience_turns);
        }
      }
    }
  }

  return order.map((id) => {
    const st = byId.get(id);
    const out = { proficiency: id };
    if (st.required) {
      out.required = true;
      return out;
    }
    if (st.allHaveTime && st.maxTime !== undefined) {
      out.time_multiplier = st.maxTime;
    }
    if (st.allHavePenalty && st.maxPenalty !== undefined) {
      out.skill_penalty = st.maxPenalty;
    }
    if (st.hasLearning) {
      out.learning_time_multiplier = st.maxLearning;
    }
    if (st.allHaveMaxExp) {
      if (st.maxExpTurns !== undefined) {
        out.max_experience = formatSecondsDuration(st.maxExpTurns);
      } else if (st.maxExpRaw !== undefined) {
        out.max_experience = st.maxExpRaw;
      }
    }
    return out;
  });
}

function normalizeBlueprintTokens(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return undefined;
  const out = [];
  for (const tok of tokens) {
    if (isPlainObject(tok) && typeof tok.id === "string") {
      if (tok.amount !== undefined && tok.amount !== 1) {
        out.push({ id: tok.id, amount: tok.amount });
      } else {
        out.push({ id: tok.id });
      }
    } else if (typeof tok === "string") {
      out.push({ id: tok });
    }
  }
  return out.length > 0 ? out : undefined;
}

function normalizeCampBlueprint(bp, dst) {
  if (!isPlainObject(bp)) return;
  if (typeof bp.update === "string" && bp.update) {
    dst.construction_blueprint = bp.update;
  }
  if (bp.name !== undefined) {
    dst.blueprint_name = normText(bp.name);
  }
  if (Array.isArray(bp.resources) && bp.resources.length > 0) {
    dst.blueprint_resources = [...bp.resources];
  }
  const provides = normalizeBlueprintTokens(bp.provides);
  if (provides) dst.blueprint_provides = provides;
  const requires = normalizeBlueprintTokens(bp.requires);
  if (requires) dst.blueprint_requires = requires;
  const excludes = normalizeBlueprintTokens(bp.excludes);
  if (excludes) dst.blueprint_excludes = excludes;

  if (bp.check_needs === false) {
    dst.check_blueprint_needs = false;
  }

  if (isPlainObject(bp.parameter_labels)) {
    const paramNames = {};
    for (const [param, choices] of Object.entries(bp.parameter_labels)) {
      if (isPlainObject(choices)) {
        paramNames[param] = {};
        for (const [valId, label] of Object.entries(choices)) {
          paramNames[param][valId] = normText(label);
        }
      }
    }
    if (Object.keys(paramNames).length > 0) {
      dst.blueprint_parameter_names = paramNames;
    }
  }

  if (isPlainObject(bp.needs)) {
    const needsOut = {};
    if (typeof bp.needs.duration_moves === "number" && bp.needs.duration_moves > 0) {
      needsOut.time = formatMovesDuration(bp.needs.duration_moves);
    }
    if (isPlainObject(bp.needs.skills)) {
      const skills = Object.entries(bp.needs.skills);
      if (skills.length > 0) needsOut.skills = skills;
    }
    const inline = {};
    if (Array.isArray(bp.needs.tools) && bp.needs.tools.length > 0) {
      const t = bp.needs.tools.map(normToolAlternatives).filter(Boolean);
      if (t.length > 0) inline.tools = t;
    }
    if (Array.isArray(bp.needs.qualities) && bp.needs.qualities.length > 0) {
      const q = bp.needs.qualities
        .map((g) => {
          const nq = normQualityAlternatives(g);
          return nq ? (Array.isArray(nq) ? nq : [nq]) : null;
        })
        .filter(Boolean);
      if (q.length > 0) inline.qualities = q;
    }
    if (Array.isArray(bp.needs.components) && bp.needs.components.length > 0) {
      const c = bp.needs.components.map(normComponentAlternatives).filter(Boolean);
      if (c.length > 0) inline.components = c;
    }
    if (Object.keys(inline).length > 0) {
      needsOut.inline = inline;
    }
    if (Object.keys(needsOut).length > 0) {
      dst.blueprint_needs = needsOut;
    }
  }
}

function normalizeStepObject(s) {
  const stepOut = {};
  if (s.name !== undefined) stepOut.name = normText(s.name);
  if (s.duration_moves !== undefined) {
    stepOut.time = formatMovesDuration(s.duration_moves);
  } else if (s.time !== undefined) {
    stepOut.time = formatMovesDuration(s.time);
  }
  if (s.activity_level !== undefined) {
    const act = normActivityLevel(s.activity_level);
    if (act) stepOut.activity_level = act;
  }
  if (typeof s.attention === "string" && s.attention !== "none") {
    stepOut.attention = s.attention;
  }
  if (s.max_time_turns !== undefined) {
    stepOut.max_time = formatSecondsDuration(s.max_time_turns);
  }
  if (s.grace_period_turns !== undefined) {
    stepOut.grace_period = formatSecondsDuration(s.grace_period_turns);
  }
  if (s.unattended_message !== undefined) {
    stepOut.unattend_message = normText(s.unattended_message);
  }
  if (isPlainObject(s.batch)) {
    if (s.batch.setup_moves !== undefined) {
      const linear = {
        mode: "linear",
        setup: formatMovesDuration(s.batch.setup_moves),
      };
      if (s.batch.max_batch !== undefined && s.batch.max_batch !== null) {
        linear.max = s.batch.max_batch;
      }
      stepOut.batch_time_factors = linear;
    } else if (s.batch.discount_percent !== undefined) {
      stepOut.batch_time_factors = [s.batch.discount_percent, s.batch.at_batch ?? 1];
    }
  }
  if (Array.isArray(s.qualities) && s.qualities.length > 0) {
    const qs = s.qualities.map(normQualityAlternatives).filter(Boolean);
    if (qs.length > 0) stepOut.qualities = qs;
  }
  if (Array.isArray(s.proficiencies) && s.proficiencies.length > 0) {
    const ps = s.proficiencies
      .map((p) => normProficiencyEntry(p.id ?? p.proficiency, p))
      .filter(Boolean);
    if (ps.length > 0) stepOut.proficiencies = ps;
  }
  if (Array.isArray(s.tools) && s.tools.length > 0) {
    const ts = s.tools.map(normToolAlternatives).filter(Boolean);
    if (ts.length > 0) stepOut.tools = ts;
  }
  if (Array.isArray(s.requirements) && s.requirements.length > 0) {
    const us = s.requirements
      .filter((r) => isPlainObject(r) && typeof r.id === "string")
      .map((r) => [r.id, r.multiplier ?? 1]);
    if (us.length > 0) stepOut.using = us;
  }
  return stepOut;
}

/**
 * Normalize `Recipe` (`type: "recipe" | "uncraft" | "practice"`).
 */
function normalizeRecipeRecord(rec) {
  if (rec.op === "retire_recipe") {
    const [rawId, rawResult] = Array.isArray(rec.extra) ? rec.extra : [];
    const out = { type: "recipe", obsolete: true };
    if (typeof rawResult === "string" && rawResult) {
      out.result = rawResult;
      if (
        typeof rawId === "string" &&
        rawId !== rawResult &&
        rawId.startsWith(`${rawResult}_`)
      ) {
        out.id_suffix = rawId.slice(rawResult.length + 1);
      }
    } else if (typeof rawId === "string" && rawId) {
      out.id = rawId;
    }
    out.__filename = formatFilename(rec);
    return sanitizeOutput(out);
  }

  let builder = rec;
  if (rec.op === "upsert_uncraft" && isPlainObject(rec.opts) && rec.opts.__builder === "Recipe") {
    builder = rec.opts;
  }

  let opts = builder.opts;
  let calls = Array.isArray(builder.calls) ? builder.calls : [];

  if (rec.kind === "edit_recipe" && typeof opts === "string") {
    const prev = recipesById.get(opts);
    if (prev) {
      opts = { ...prev.opts };
      calls = [...prev.calls, ...calls];
    } else {
      opts = { id: opts };
    }
  } else {
    opts = isPlainObject(opts) ? opts : {};
  }

  if (typeof opts.id === "string" && opts.id) {
    recipesById.set(opts.id, { opts, calls });
  }

  const practiceSpec = isPlainObject(opts.practice)
    ? opts.practice
    : isPlainObject(opts.practice_data)
      ? opts.practice_data
      : null;

  const isUncraft = opts.uncraft === true || rec.op === "upsert_uncraft";
  const type = isUncraft ? "uncraft" : practiceSpec ? "practice" : "recipe";

  const out = { type };

  // Identity (`result`, `abstract`, `id`, `id_suffix`, `variant`, `copy-from`)
  const copyFrom = opts.copy_from ?? opts["copy-from"];
  if (copyFrom !== undefined) {
    out["copy-from"] = copyFrom;
  }

  if (opts.abstract !== undefined && opts.abstract !== false) {
    out.abstract =
      typeof opts.abstract === "string"
        ? opts.abstract
        : typeof opts.id === "string"
          ? opts.id
          : String(opts.abstract);
  } else if (type === "uncraft") {
    if (typeof opts.result === "string" && opts.result) {
      out.result = opts.result;
    }
  } else if (type === "practice") {
    if (typeof opts.id === "string" && opts.id) {
      out.id = opts.id;
    }
  } else {
    // type === "recipe"
    if (typeof opts.result === "string" && opts.result) {
      out.result = opts.result;
      if (typeof opts.variant === "string" && opts.variant) {
        out.variant = opts.variant;
      }
      if (typeof opts.id_suffix === "string" && opts.id_suffix) {
        out.id_suffix = opts.id_suffix;
      } else if (typeof opts.id === "string" && opts.id) {
        const baseId =
          opts.result + (opts.variant ? `_${opts.variant}` : "");
        if (opts.id !== baseId) {
          if (opts.id.startsWith(`${baseId}_`)) {
            out.id_suffix = opts.id.slice(baseId.length + 1);
          } else {
            out.id_suffix = opts.id;
          }
        }
      }
    } else {
      if (typeof opts.id === "string" && opts.id) {
        out.id = opts.id;
      }
      if (typeof opts.variant === "string" && opts.variant) {
        out.variant = opts.variant;
      }
    }
  }

  if (opts.obsolete === true) {
    out.obsolete = true;
  }

  if (opts.name !== undefined) {
    out.name = normText(opts.name);
  }
  if (opts.description !== undefined) {
    out.description = normText(opts.description);
  }

  if (type !== "uncraft") {
    if (typeof opts.category === "string" && opts.category) {
      out.category = opts.category;
    }
    if (typeof opts.subcategory === "string" && opts.subcategory) {
      out.subcategory = opts.subcategory;
    }
  }

  const skillUsed = opts.skill ?? opts.skill_used;
  if (typeof skillUsed === "string" && skillUsed) {
    out.skill_used = skillUsed;
  }
  if (typeof opts.difficulty === "number") {
    out.difficulty = opts.difficulty;
  }

  if (practiceSpec) {
    const pd = {
      min_difficulty: practiceSpec.min_difficulty ?? 0,
      max_difficulty: practiceSpec.max_difficulty ?? 9,
    };
    if (practiceSpec.skill_limit !== undefined) {
      pd.skill_limit = practiceSpec.skill_limit;
    }
    out.practice_data = pd;
  }

  // Accumulators for fluent `:calls`
  let durationMoves =
    opts.duration_moves !== undefined ? opts.duration_moves : opts.time;
  let resultCharges = opts.charges ?? opts.result_charges;
  let batchTimeFactors = opts.batch_time_factors;
  const requiredSkills = new Map();
  if (Array.isArray(opts.skills_required) && opts.skills_required.length > 0) {
    if (Array.isArray(opts.skills_required[0])) {
      for (const [sk, lv] of opts.skills_required) {
        if (typeof sk === "string") requiredSkills.set(sk, lv);
      }
    } else if (typeof opts.skills_required[0] === "string") {
      requiredSkills.set(opts.skills_required[0], opts.skills_required[1]);
    }
  }

  const autolearnSkills = new Map();
  const decompSkills = new Map();
  const externalReqs = new Map();
  const proficiencies = [];
  const books = [];
  let hasBookOptions = false;
  const components = [];
  const tools = [];
  const qualities = [];
  const byproducts = new Map();
  let byproductGroup;
  const deleteFlags = Array.isArray(opts.delete_flags)
    ? [...opts.delete_flags]
    : [];
  const rawSteps = [];
  let campBlueprint = null;
  const requiredStats = {};

  for (const call of calls) {
    if (!Array.isArray(call) || typeof call[0] !== "string") continue;
    const [method, a1, a2, a3, a4] = call;
    switch (method) {
      case "duration_moves":
        durationMoves = a1;
        break;
      case "result_charges":
        resultCharges = a1;
        break;
      case "component": {
        const c = formatComponentChoice(a1, a2 ?? 1, a3 === true, a4 !== false);
        if (c) components.push([c]);
        break;
      }
      case "component_any": {
        const g = normComponentAlternatives(a1);
        if (g) components.push(g);
        break;
      }
      case "tool": {
        const t = formatToolChoice(a1, {
          count: a2 ?? 1,
          requirement: a3 === true,
        });
        if (t) tools.push([t]);
        break;
      }
      case "tool_charges": {
        const t = formatToolChoice(a1, {
          charges: a2 ?? 1,
          requirement: a3 === true,
        });
        if (t) tools.push([t]);
        break;
      }
      case "tool_any": {
        const g = normToolAlternatives(a1);
        if (g) tools.push(g);
        break;
      }
      case "quality": {
        const q = formatQualityChoice(a1, a2 ?? 1, a3 ?? 1);
        if (q) qualities.push(q);
        break;
      }
      case "quality_any": {
        const q = normQualityAlternatives(a1);
        if (q) qualities.push(q);
        break;
      }
      case "learn_by_disassembly":
        if (typeof a1 === "string" && a1) {
          decompSkills.set(a1, a2 ?? 0);
        }
        break;
      case "requires_skill":
        if (typeof a1 === "string" && a1) {
          requiredSkills.set(a1, a2 ?? 0);
        }
        break;
      case "requires_stat":
        if (typeof a1 === "string" && a1 in STAT_KEY_MAP) {
          const statKey = STAT_KEY_MAP[a1];
          if (typeof a2 === "number" && a2 > 0) {
            requiredStats[statKey] = a2;
          } else {
            delete requiredStats[statKey];
          }
        }
        break;
      case "requirement":
        if (typeof a1 === "string" && a1) {
          externalReqs.set(a1, a2 ?? 1);
        }
        break;
      case "proficiency": {
        const p = normProficiencyEntry(a1, a2);
        if (p) proficiencies.push(p);
        break;
      }
      case "book":
        if (typeof a1 === "string" && a1) {
          const hasOpts =
            isPlainObject(a3) &&
            (a3.name !== undefined || a3.hidden === true);
          if (hasOpts) hasBookOptions = true;
          books.push({ bookId: a1, level: a2, opts: a3 });
        }
        break;
      case "learn_automatically":
        if (typeof a1 === "string" && a1) {
          autolearnSkills.set(a1, a2 ?? 0);
        }
        break;
      case "batch_discount":
        batchTimeFactors = [a1, a2];
        break;
      case "batch_setup": {
        const linear = {
          mode: "linear",
          setup: formatMovesDuration(a1),
        };
        if (a2 !== undefined && a2 !== null) {
          linear.max = a2;
        }
        batchTimeFactors = linear;
        break;
      }
      case "step":
        if (isPlainObject(a1)) {
          rawSteps.push(a1);
        }
        break;
      case "camp_blueprint":
        if (isPlainObject(a1)) {
          campBlueprint = a1;
        }
        break;
      case "byproduct":
        if (typeof a1 === "string" && a1) {
          byproducts.set(a1, (byproducts.get(a1) ?? 0) + (a2 ?? 1));
        }
        break;
      case "byproducts_from_group":
        if (typeof a1 === "string" && a1) {
          byproductGroup = a1;
        }
        break;
      case "remove_result_flag":
        if (typeof a1 === "string" && a1 && !deleteFlags.includes(a1)) {
          deleteFlags.push(a1);
        }
        break;
      case "on_complete":
      default:
        break;
    }
  }

  if (requiredSkills.size > 0) {
    out.skills_required = [...requiredSkills.entries()];
  }

  // Handle stepped recipes vs single-stage timing/exertion/requirements
  if (rawSteps.length > 0) {
    let totalMoves = 0;
    let weightedExertion = 0;
    const stepToolGroups = [...tools];
    const stepQualityGroups = [...qualities];

    for (const s of rawSteps) {
      const m = typeof s.duration_moves === "number" ? s.duration_moves : 0;
      totalMoves += m;
      weightedExertion += activityToNumber(s.activity_level) * m;

      if (Array.isArray(s.tools)) {
        for (const tg of s.tools) {
          const ntg = normToolAlternatives(tg);
          if (ntg) stepToolGroups.push(ntg);
        }
      }
      if (Array.isArray(s.qualities)) {
        for (const qg of s.qualities) {
          const nqg = normQualityAlternatives(qg);
          if (nqg) stepQualityGroups.push(nqg);
        }
      }
      if (Array.isArray(s.requirements)) {
        for (const r of s.requirements) {
          if (isPlainObject(r) && typeof r.id === "string" && r.id) {
            externalReqs.set(
              r.id,
              (externalReqs.get(r.id) ?? 0) + (r.multiplier ?? 1),
            );
          }
        }
      }
    }

    out.time = formatMovesDuration(totalMoves);
    const avgExertion =
      totalMoves > 0
        ? weightedExertion / totalMoves
        : activityToNumber(rawSteps[0]?.activity_level ?? opts.activity_level);
    const actStr = normActivityLevel(avgExertion);
    if (actStr) out.activity_level = actStr;

    const aggProfs =
      proficiencies.length > 0
        ? proficiencies
        : aggregateStepProficiencies(rawSteps);
    if (aggProfs.length > 0) {
      out.proficiencies = aggProfs;
    }

    const consolidatedQuals = consolidateQualityGroups(stepQualityGroups);
    if (consolidatedQuals.length > 0) {
      out.qualities = consolidatedQuals;
    }

    const consolidatedTools = consolidateToolGroups(stepToolGroups);
    if (consolidatedTools.length > 0) {
      out.tools = consolidatedTools;
    }

    out.steps = rawSteps.map(normalizeStepObject);
  } else {
    if (opts.activity_level !== undefined) {
      const actStr = normActivityLevel(opts.activity_level);
      if (actStr) out.activity_level = actStr;
    }

    if (durationMoves !== undefined) {
      if (!(campBlueprint && durationMoves === 0)) {
        out.time = formatMovesDuration(durationMoves);
      }
    }

    if (batchTimeFactors !== undefined) {
      out.batch_time_factors = batchTimeFactors;
    }

    if (proficiencies.length > 0) {
      out.proficiencies = proficiencies;
    }
    if (qualities.length > 0) {
      out.qualities = qualities;
    }
    if (tools.length > 0) {
      out.tools = tools;
    }
  }

  if (resultCharges !== undefined) {
    out.charges = resultCharges;
  }
  const resultMult = opts.result_multiplier ?? opts.result_mult;
  if (typeof resultMult === "number" && resultMult !== 1) {
    out.result_mult = resultMult;
  }

  if (type === "recipe") {
    if (typeof opts.disassembly_moves === "number" && opts.disassembly_moves > 0) {
      out.reversible = { time: formatMovesDuration(opts.disassembly_moves) };
    } else if (opts.reversible !== undefined) {
      out.reversible = opts.reversible;
    }
  }

  if (type !== "uncraft") {
    if (autolearnSkills.size > 0) {
      out.autolearn = [...autolearnSkills.entries()];
    } else if (Array.isArray(opts.autolearn)) {
      out.autolearn = opts.autolearn;
    } else if (typeof opts.autolearn === "boolean") {
      if (type === "practice") {
        if (opts.autolearn === true) out.autolearn = true;
      } else {
        out.autolearn = opts.autolearn;
      }
    }
    if (opts.never_learn === true) {
      out.never_learn = true;
    }
  }

  if (decompSkills.size > 0) {
    const entries = [...decompSkills.entries()];
    if (
      type === "recipe" &&
      entries.length === 1 &&
      out.skill_used &&
      entries[0][0] === out.skill_used
    ) {
      out.decomp_learn = entries[0][1];
    } else {
      out.decomp_learn = entries;
    }
  } else if (opts.decomp_learn !== undefined) {
    out.decomp_learn = opts.decomp_learn;
  }

  if (books.length > 0) {
    if (hasBookOptions) {
      const bookObj = {};
      for (const { bookId, level, opts: bOpts } of books) {
        const entry = {};
        if (typeof level === "number" && level >= 0) {
          entry.skill_level = level;
        }
        if (isPlainObject(bOpts)) {
          if (bOpts.name !== undefined) {
            entry.recipe_name = normPlainString(bOpts.name);
          }
          if (bOpts.hidden === true) {
            entry.hidden = true;
          }
        }
        bookObj[bookId] = entry;
      }
      out.book_learn = bookObj;
    } else {
      const bookArr = [];
      for (const { bookId, level } of books) {
        if (typeof level === "number" && level >= 0) {
          bookArr.push([bookId, level]);
        } else {
          bookArr.push([bookId]);
        }
      }
      out.book_learn = bookArr;
    }
  }

  if (typeof opts.container === "string" && opts.container) {
    out.container = opts.container;
  }
  if (typeof opts.container_variant === "string" && opts.container_variant) {
    out.container_variant = opts.container_variant;
  }
  if (opts.contained !== undefined) {
    out.contained = Boolean(opts.contained);
  }
  if (opts.sealed !== undefined) {
    out.sealed = Boolean(opts.sealed);
  }

  if (Array.isArray(opts.flags) && opts.flags.length > 0) {
    out.flags = [...opts.flags];
  }
  if (deleteFlags.length > 0) {
    out.delete_flags = deleteFlags;
  }

  if (
    typeof opts.morale_bonus === "number" &&
    (opts.morale_bonus !== 0 || (opts.morale_duration_turns ?? 0) > 0)
  ) {
    out.morale_modifier = [
      opts.morale_bonus,
      formatSecondsDuration(opts.morale_duration_turns ?? 0),
    ];
  }

  if (Object.keys(requiredStats).length > 0) {
    out.character_requirements = requiredStats;
  }

  if (externalReqs.size > 0) {
    out.using = [...externalReqs.entries()];
  }
  if (components.length > 0) {
    out.components = components;
  }
  if (byproducts.size > 0) {
    out.byproducts = [...byproducts.entries()];
  }
  if (byproductGroup !== undefined) {
    out.byproduct_group = byproductGroup;
  }

  if (campBlueprint) {
    normalizeCampBlueprint(campBlueprint, out);
  }

  out.__filename = formatFilename(rec);
  return sanitizeOutput(out);
}

/**
 * Parse a Requirement builder (`{ opts, calls }`) into `{ id, name, components, tools, qualities }`.
 */
function parseRequirementBuilder(builder) {
  const rawOpts = builder?.opts;
  const opts =
    typeof rawOpts === "string"
      ? { id: rawOpts }
      : isPlainObject(rawOpts)
        ? rawOpts
        : {};
  const calls = Array.isArray(builder?.calls) ? builder.calls : [];

  const components = [];
  const tools = [];
  const qualities = [];

  for (const call of calls) {
    if (!Array.isArray(call) || typeof call[0] !== "string") continue;
    const [method, a1, a2, a3] = call;
    switch (method) {
      case "component": {
        const c = formatComponentChoice(a1, a2 ?? 1, a3 === true, true);
        if (c) components.push([c]);
        break;
      }
      case "component_any": {
        const g = normComponentAlternatives(a1);
        if (g) components.push(g);
        break;
      }
      case "tool": {
        const t = formatToolChoice(a1, {
          count: a2 ?? 1,
          requirement: a3 === true,
        });
        if (t) tools.push([t]);
        break;
      }
      case "tool_charges": {
        const t = formatToolChoice(a1, {
          charges: a2 ?? 1,
          requirement: a3 === true,
        });
        if (t) tools.push([t]);
        break;
      }
      case "tool_any": {
        const g = normToolAlternatives(a1);
        if (g) tools.push(g);
        break;
      }
      case "quality": {
        const q = formatQualityChoice(a1, a2 ?? 1, a3 ?? 1);
        if (q) qualities.push(q);
        break;
      }
      case "quality_any": {
        const q = normQualityAlternatives(a1);
        if (q) qualities.push(q);
        break;
      }
      default:
        break;
    }
  }

  return {
    id: opts.id,
    name: opts.name !== undefined ? normText(opts.name) : undefined,
    components,
    tools,
    qualities,
  };
}

function cloneReqGroups(groups) {
  return groups.map((g) =>
    Array.isArray(g)
      ? g.map((x) => (Array.isArray(x) ? [...x] : isPlainObject(x) ? { ...x } : x))
      : isPlainObject(g)
        ? { ...g }
        : g,
  );
}

/**
 * Normalize `Requirement` and `merge_requirement` using C++ `requirement_data::merge_requirement`
 * layer semantics (`src/domains/crafting/requirements.cpp`).
 */
function normalizeRequirementRecord(rec) {
  const isMerge =
    rec.op === "merge_requirement" ||
    rec.kind === "edit_requirement" ||
    rec.op === "edit" ||
    rec.op === "upsert";

  const primaryBuilder =
    rec.op === "merge_requirement" ? rec.extra?.[0] : rec;
  const altBuilder =
    rec.op === "merge_requirement" ? rec.extra?.[1] : null;

  const parsed = parseRequirementBuilder(primaryBuilder);
  const altParsed = altBuilder ? parseRequirementBuilder(altBuilder) : null;
  const id = parsed.id;

  let state;
  if (isMerge && id && requirementsById.has(id)) {
    const prev = requirementsById.get(id);
    state = {
      name: parsed.name !== undefined ? parsed.name : prev.name,
      components:
        parsed.components.length > 0
          ? cloneReqGroups(parsed.components)
          : cloneReqGroups(prev.components),
      tools:
        parsed.tools.length > 0
          ? cloneReqGroups(parsed.tools)
          : cloneReqGroups(prev.tools),
      qualities:
        parsed.qualities.length > 0
          ? cloneReqGroups(parsed.qualities)
          : cloneReqGroups(prev.qualities),
    };
  } else {
    state = {
      name: parsed.name,
      components: cloneReqGroups(parsed.components),
      tools: cloneReqGroups(parsed.tools),
      qualities: cloneReqGroups(parsed.qualities),
    };
  }

  if (altParsed) {
    const compLen = Math.min(state.components.length, altParsed.components.length);
    for (let i = 0; i < compLen; i++) {
      state.components[i] = [...state.components[i], ...altParsed.components[i]];
    }
    const toolLen = Math.min(state.tools.length, altParsed.tools.length);
    for (let i = 0; i < toolLen; i++) {
      state.tools[i] = [...state.tools[i], ...altParsed.tools[i]];
    }
    const qualLen = Math.min(state.qualities.length, altParsed.qualities.length);
    for (let i = 0; i < qualLen; i++) {
      const curQ = Array.isArray(state.qualities[i])
        ? state.qualities[i]
        : [state.qualities[i]];
      const addQ = Array.isArray(altParsed.qualities[i])
        ? altParsed.qualities[i]
        : [altParsed.qualities[i]];
      state.qualities[i] = [...curQ, ...addQ];
    }
  }

  if (id) {
    requirementsById.set(id, state);
  }

  const out = {
    id,
    type: "requirement",
  };
  if (state.name !== undefined) {
    out.name = state.name;
  }
  if (state.components.length > 0) {
    out.components = cloneReqGroups(state.components);
  }
  if (state.qualities.length > 0) {
    out.qualities = cloneReqGroups(state.qualities);
  }
  if (state.tools.length > 0) {
    out.tools = cloneReqGroups(state.tools);
  }
  out.__filename = formatFilename(rec);
  return sanitizeOutput(out);
}

function normPreFlags(preFlags) {
  if (typeof preFlags === "string") return preFlags;
  if (isPlainObject(preFlags) && typeof preFlags.flag === "string") {
    return {
      flag: preFlags.flag,
      force_terrain: Boolean(preFlags.force_terrain),
    };
  }
  if (Array.isArray(preFlags)) {
    if (preFlags.length === 0) return [];
    if (preFlags.every((x) => typeof x === "string")) {
      return [...preFlags];
    }
    return preFlags.map((x) =>
      typeof x === "string"
        ? { flag: x, force_terrain: false }
        : { flag: x.flag, force_terrain: Boolean(x.force_terrain) },
    );
  }
  return undefined;
}

function normStaticQualityGroup(group) {
  if (isPlainObject(group) && typeof group.id === "string") {
    return formatQualityChoice(
      group.id,
      group.level ?? 1,
      group.amount ?? group.count ?? 1,
    );
  }
  if (Array.isArray(group)) {
    return group
      .filter((q) => isPlainObject(q) && typeof q.id === "string")
      .map((q) =>
        formatQualityChoice(q.id, q.level ?? 1, q.amount ?? q.count ?? 1),
      );
  }
  return null;
}

function normStaticRequirementGroup(group, isTool) {
  if (!Array.isArray(group)) return null;
  const out = [];
  for (const choice of group) {
    if (typeof choice === "string" && isTool) {
      out.push(choice);
    } else if (Array.isArray(choice) && choice.length >= 2) {
      const [id, count, flag] = choice;
      if (flag === "LIST" || (!isTool && flag === "NO_RECOVER")) {
        out.push([id, count, flag]);
      } else {
        out.push([id, count]);
      }
    } else if (isPlainObject(choice) && typeof choice.id === "string") {
      if (isTool) {
        const t = formatToolChoice(choice.id, choice);
        if (t) out.push(t);
      } else {
        const c = formatComponentChoice(
          choice.id,
          choice.count ?? 1,
          choice.requirement === true,
          choice.recoverable !== false,
        );
        if (c) out.push(c);
      }
    }
  }
  return out.length > 0 ? out : null;
}

/**
 * Normalize `define_construction` / `patch_construction` following
 * `write_static_construction` in `src/scripting/lua_platform/loader/static_construction_fields.cpp`.
 */
function normalizeConstructionRecord(rec) {
  let opts = isPlainObject(rec.opts) ? rec.opts : {};
  if (rec.op === "patch_construction" && opts.id && constructionsById.has(opts.id)) {
    opts = { ...constructionsById.get(opts.id), ...opts };
  }
  if (opts.id) {
    constructionsById.set(opts.id, opts);
  }

  const out = {
    type: "construction",
    id: opts.id,
    group: opts.group,
  };

  if (opts.category !== undefined) out.category = opts.category;
  if (opts.skill !== undefined) out.skill = opts.skill;
  if (opts.difficulty !== undefined) out.difficulty = opts.difficulty;

  if (Array.isArray(opts.required_skills) && opts.required_skills.length > 0) {
    out.required_skills = opts.required_skills.map((entry) => [
      entry[0],
      entry[1],
    ]);
  }

  const timeVal = opts.duration ?? opts.time;
  if (timeVal !== undefined) {
    out.time = timeVal;
  }

  if (opts.activity_level !== undefined) {
    const act = normActivityLevel(opts.activity_level);
    if (act) out.activity_level = act;
  }

  const usingReqs = opts.using_requirements ?? opts.using;
  if (typeof usingReqs === "string") {
    out.using = usingReqs;
  } else if (Array.isArray(usingReqs) && usingReqs.length > 0) {
    out.using = usingReqs.map((entry) =>
      entry[2] === "LIST" ? [entry[0], entry[1], "LIST"] : [entry[0], entry[1]],
    );
  }

  if (opts.pre_note !== undefined) {
    out.pre_note = normPlainString(opts.pre_note);
  }
  if (opts.pre_terrain !== undefined) {
    out.pre_terrain = opts.pre_terrain;
  }
  if (opts.post_terrain !== undefined) {
    out.post_terrain = opts.post_terrain;
  }

  if (opts.pre_flags !== undefined) {
    const pf = normPreFlags(opts.pre_flags);
    if (pf !== undefined) out.pre_flags = pf;
  }
  if (opts.post_flags !== undefined) {
    out.post_flags = Array.isArray(opts.post_flags)
      ? [...opts.post_flags]
      : [opts.post_flags];
  }

  const preSpecial = opts.pre_checks ?? opts.pre_special;
  if (preSpecial !== undefined) {
    out.pre_special = preSpecial;
  }
  const postSpecial = opts.completion_actions ?? opts.post_special;
  if (postSpecial !== undefined) {
    out.post_special = postSpecial;
  }
  const turnAction = opts.turn_action ?? opts.do_turn_special;
  if (turnAction !== undefined) {
    out.do_turn_special = turnAction;
  }
  if (opts.explain_failure !== undefined) {
    out.explain_failure = normPlainString(opts.explain_failure);
  }

  if (opts.vehicle_start !== undefined) {
    out.vehicle_start = Boolean(opts.vehicle_start);
  }
  if (opts.on_display !== undefined) {
    out.on_display = Boolean(opts.on_display);
  }
  if (opts.dark_craftable !== undefined) {
    out.dark_craftable = Boolean(opts.dark_craftable);
  }
  if (opts.strict !== undefined) {
    out.strict = Boolean(opts.strict);
  }

  if (typeof opts.byproducts === "string") {
    out.byproducts = opts.byproducts;
  } else if (Array.isArray(opts.byproducts) && opts.byproducts.length > 0) {
    out.byproducts = opts.byproducts.map((bp) => {
      const entry = {};
      if (bp.item !== undefined) entry.item = bp.item;
      if (bp.group !== undefined) entry.group = bp.group;
      if (bp.count !== undefined) entry.count = bp.count;
      if (bp.charges !== undefined) entry.charges = bp.charges;
      if (bp.prob !== undefined) entry.prob = bp.prob;
      else if (bp.chance !== undefined) entry.prob = bp.chance;
      return entry;
    });
  }

  if (Array.isArray(opts.qualities) && opts.qualities.length > 0) {
    const qs = opts.qualities.map(normStaticQualityGroup).filter(Boolean);
    if (qs.length > 0) out.qualities = qs;
  }
  if (Array.isArray(opts.tools) && opts.tools.length > 0) {
    const ts = opts.tools
      .map((g) => normStaticRequirementGroup(g, true))
      .filter(Boolean);
    if (ts.length > 0) out.tools = ts;
  }
  if (Array.isArray(opts.components) && opts.components.length > 0) {
    const cs = opts.components
      .map((g) => normStaticRequirementGroup(g, false))
      .filter(Boolean);
    if (cs.length > 0) out.components = cs;
  }

  out.__filename = formatFilename(rec);
  return sanitizeOutput(out);
}

function normalizeSimpleNamedCatalog(rec, typeName, store) {
  let opts = rec.opts;
  if (typeof opts === "string") {
    opts = store.get(opts) ?? { id: opts };
  } else {
    opts = isPlainObject(opts) ? opts : {};
  }
  if (opts.id) {
    store.set(opts.id, opts);
  }
  const out = {
    type: typeName,
    id: opts.id,
    name: opts.name !== undefined ? normText(opts.name) : opts.id,
    __filename: formatFilename(rec),
  };
  return sanitizeOutput(out);
}

function normalizeRecipeCategoryRecord(rec) {
  let opts = rec.opts;
  let calls = Array.isArray(rec.calls) ? rec.calls : [];
  if (typeof opts === "string") {
    const prev = recipeCategoriesById.get(opts);
    if (prev) {
      opts = { ...prev.opts };
      calls = [...prev.calls, ...calls];
    } else {
      opts = { id: opts };
    }
  } else {
    opts = isPlainObject(opts) ? opts : {};
    if (rec.op === "patch_recipe_category" && opts.id && recipeCategoriesById.has(opts.id)) {
      opts = { ...recipeCategoriesById.get(opts.id).opts, ...opts };
    }
  }
  if (opts.id) {
    recipeCategoriesById.set(opts.id, { opts, calls });
  }

  const out = {
    type: "recipe_category",
    id: opts.id,
  };

  if (opts.hidden === true || opts.is_hidden === true) out.is_hidden = true;
  if (opts.practice === true || opts.is_practice === true) out.is_practice = true;
  if (opts.building === true || opts.is_building === true) out.is_building = true;
  if (opts.wildcard === true || opts.is_wildcard === true) out.is_wildcard = true;

  const subcats = [];
  const initSubs = opts.recipe_subcategories ?? opts.subcategories;
  if (Array.isArray(initSubs)) {
    for (const s of initSubs) {
      if (typeof s === "string" && s) subcats.push(s);
    }
  }
  for (const call of calls) {
    if (Array.isArray(call) && call[0] === "subcategory" && typeof call[1] === "string" && call[1]) {
      subcats.push(call[1]);
    }
  }
  if (subcats.length > 0) {
    out.recipe_subcategories = subcats;
  }

  out.__filename = formatFilename(rec);
  return sanitizeOutput(out);
}

/**
 * Final recursive cleanup pass guaranteeing no `{ __t: "s"|"p"|"g", ... }` markers
 * or `"__lua_fn__"` sentinel values survive anywhere in emitted JSON.
 */
function sanitizeOutput(val) {
  if (val === "__lua_fn__") return undefined;
  if (Array.isArray(val)) {
    const out = [];
    for (const item of val) {
      const cleaned = sanitizeOutput(item);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (isPlainObject(val)) {
    if (val.__t === "s" || val.__t === "p" || val.__t === "g") {
      return normText(val);
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      const cleaned = sanitizeOutput(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return val;
}

/**
 * Normalize one extracted CCB Lua content record if it belongs to the
 * recipes / requirements / construction domain; return `null` otherwise.
 */
export function normalizeDomainRecord(rec) {
  if (!isPlainObject(rec)) return null;

  const { op, kind } = rec;

  if (
    kind === "Recipe" ||
    kind === "edit_recipe" ||
    op === "retire_recipe" ||
    op === "upsert_uncraft"
  ) {
    return normalizeRecipeRecord(rec);
  }

  if (
    kind === "Requirement" ||
    kind === "edit_requirement" ||
    op === "merge_requirement"
  ) {
    return normalizeRequirementRecord(rec);
  }

  if (op === "define_construction" || op === "patch_construction") {
    return normalizeConstructionRecord(rec);
  }

  if (kind === "ConstructionGroup" || kind === "edit_construction_group") {
    return normalizeSimpleNamedCatalog(
      rec,
      "construction_group",
      constructionGroupsById,
    );
  }

  if (kind === "ConstructionCategory" || kind === "edit_construction_category") {
    return normalizeSimpleNamedCatalog(
      rec,
      "construction_category",
      constructionCategoriesById,
    );
  }

  if (
    kind === "RecipeCategory" ||
    kind === "edit_recipe_category" ||
    op === "define_recipe_category" ||
    op === "patch_recipe_category"
  ) {
    return normalizeRecipeCategoryRecord(rec);
  }

  return null;
}

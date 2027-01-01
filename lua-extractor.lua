-- CCB Lua Platform v1 static & builder content extractor -> NDJSON
-- Executes ordered *.data.lua files and data/{core,mods/dda}/main.lua inside a
-- pure Lua 5.4 sandbox and emits one JSON line per content registration.

local ccb_root = assert(arg[1], "usage: lua5.4 lua-extractor.lua <ccb-root-dir>")

-- Fast pure-Lua JSON encoder (handles dense arrays, string-keyed objects, booleans, numbers)
local esc_map = {
    ['"'] = '\\"',
    ['\\'] = '\\\\',
    ['\b'] = '\\b',
    ['\f'] = '\\f',
    ['\n'] = '\\n',
    ['\r'] = '\\r',
    ['\t'] = '\\t',
}
for i = 0, 31 do
    local ch = string.char(i)
    if not esc_map[ch] then
        esc_map[ch] = string.format("\\u%04x", i)
    end
end

local function escape_str(s)
    return '"' .. s:gsub('[%z\1-\31"\\]', esc_map) .. '"'
end

local encode_json
encode_json = function(val, seen)
    local tv = type(val)
    if tv == "nil" then
        return "null"
    elseif tv == "boolean" then
        return val and "true" or "false"
    elseif tv == "number" then
        if val ~= val or val == math.huge or val == -math.huge then
            return "null"
        end
        if math.type(val) == "integer" then
            return string.format("%d", val)
        end
        return string.format("%.15g", val)
    elseif tv == "string" then
        return escape_str(val)
    elseif tv == "function" or tv == "userdata" or tv == "thread" then
        return '"__lua_fn__"'
    elseif tv == "table" then
        if rawget(val, "__is_noop") then
            return "null"
        end
        if rawget(val, "__is_ccb_builder") then
            return encode_json({
                __builder = rawget(val, "__kind"),
                opts = rawget(val, "__opts"),
                calls = rawget(val, "__calls"),
            }, seen)
        end
        seen = seen or {}
        if seen[val] then
            return "null"
        end
        seen[val] = true

        -- Check if table is a dense 1..N array (or empty table -> [])
        local n = 0
        local max_i = 0
        local is_array = true
        for k, _ in next, val do
            n = n + 1
            if type(k) == "number" and math.type(k) == "integer" and k >= 1 then
                if k > max_i then max_i = k end
            else
                is_array = false
                break
            end
        end
        if is_array and max_i == n then
            if n == 0 then
                seen[val] = nil
                return "[]"
            end
            local parts = {}
            for i = 1, n do
                parts[i] = encode_json(rawget(val, i), seen)
            end
            seen[val] = nil
            return "[" .. table.concat(parts, ",") .. "]"
        end

        local parts = {}
        for k, v in next, val do
            if type(v) ~= "function" and not (type(v) == "table" and rawget(v, "__is_noop")) then
                local ks = type(k) == "string" and k or tostring(k)
                parts[#parts + 1] = escape_str(ks) .. ":" .. encode_json(v, seen)
            end
        end
        seen[val] = nil
        return "{" .. table.concat(parts, ",") .. "}"
    end
    return "null"
end

local out = io.stdout

local function caller_loc(level)
    for lv = (level or 3), (level or 3) + 6 do
        local info = debug.getinfo(lv, "Sl")
        if not info then break end
        local src = info.source or ""
        if src:sub(1, 1) == "@" then
            src = src:sub(2)
            if src:sub(1, #ccb_root + 1) == ccb_root .. "/" then
                src = src:sub(#ccb_root + 2)
            end
            if not src:find("lua%-extractor%.lua$") then
                return src, info.currentline or 1
            end
        end
    end
    return "unknown", 1
end

local noop_mt
noop_mt = {
    __index = function(_, _)
        return setmetatable({ __is_noop = true }, noop_mt)
    end,
    __call = function(self, ...)
        return self
    end,
}
local function make_noop()
    return setmetatable({ __is_noop = true }, noop_mt)
end

local builder_mt = {
    __index = function(self, method)
        return function(obj, ...)
            local args = { ... }
            local call_rec = { method }
            for i = 1, select("#", ...) do
                call_rec[i + 1] = args[i]
            end
            local calls = rawget(self, "__calls")
            calls[#calls + 1] = call_rec
            return obj
        end
    end,
}

local function make_builder(kind, opts, level)
    local file, line = caller_loc((level or 2) + 1)
    return setmetatable({
        __is_ccb_builder = true,
        __kind = kind,
        __opts = opts,
        __calls = {},
        __file = file,
        __line = line,
    }, builder_mt)
end

local function emit_record(rec)
    out:write(encode_json(rec), "\n")
end

local content = {}

local function resolve_ctx(ctx)
    if type(ctx) == "string" then
        return ctx
    elseif type(ctx) == "table" then
        local c = rawget(ctx, "context") or rawget(ctx, "ctxt")
        if type(c) == "string" then
            return c
        end
    end
    return nil
end

function content.text(str, ctx)
    local c = resolve_ctx(ctx)
    if c ~= nil then
        return { __t = "s", str = str, ctxt = c }
    end
    return { __t = "s", str = str }
end

function content.plural_text(sg, pl, ctx)
    local c = resolve_ctx(ctx)
    if c ~= nil then
        return { __t = "p", str = sg, str_pl = pl, ctxt = c }
    end
    return { __t = "p", str = sg, str_pl = pl }
end

function content.text_without_extraction(str, pl, ctx)
    local c = resolve_ctx(ctx)
    if type(pl) == "string" and pl ~= "" then
        if c ~= nil then
            return { __t = "p", str = str, str_pl = pl, ctxt = c }
        end
        return { __t = "p", str = str, str_pl = pl }
    end
    if c ~= nil then
        return { __t = "s", str = str, ctxt = c }
    end
    return str
end

function content.gendered_line(text, opts)
    return { __t = "g", str = text, opts = opts }
end

function content.is_mod_active(id)
    return id == "ccb" or id == "dda"
end

for _, op in ipairs({ "add", "upsert", "replace", "edit" }) do
    content[op] = function(entry, ...)
        if type(entry) == "table" and rawget(entry, "__is_ccb_builder") then
            emit_record({
                op = op,
                kind = rawget(entry, "__kind"),
                opts = rawget(entry, "__opts"),
                calls = rawget(entry, "__calls"),
                file = rawget(entry, "__file"),
                line = rawget(entry, "__line"),
            })
        else
            local file, line = caller_loc(3)
            emit_record({
                op = op,
                kind = "raw",
                opts = entry,
                extra = { ... },
                file = file,
                line = line,
            })
        end
        return entry
    end
end

setmetatable(content, {
    __index = function(_, key)
        if type(key) ~= "string" then return make_noop() end
        if key:sub(1, 7) == "define_" or key:sub(1, 6) == "patch_" then
            return function(opts, ...)
                local file, line = caller_loc(3)
                emit_record({
                    op = key,
                    opts = opts,
                    extra = { ... },
                    file = file,
                    line = line,
                })
            end
        elseif key:sub(1, 7) == "upsert_" or key:sub(1, 5) == "edit_" then
            local action_op = key:sub(1, 7) == "upsert_" and "upsert" or "edit"
            return function(entry, ...)
                if type(entry) == "table" and rawget(entry, "__is_ccb_builder") then
                    emit_record({
                        op = action_op,
                        kind = rawget(entry, "__kind"),
                        opts = rawget(entry, "__opts"),
                        calls = rawget(entry, "__calls"),
                        file = rawget(entry, "__file"),
                        line = rawget(entry, "__line"),
                    })
                    return entry
                end
                return make_builder(key, entry, 2)
            end
        elseif key:sub(1, 1):match("%u") then
            return function(opts)
                return make_builder(key, opts, 2)
            end
        else
            return setmetatable({}, {
                __index = function(_, subk)
                    return function(...)
                        return { __helper = key .. "." .. tostring(subk), args = { ... } }
                    end
                end,
                __call = function(_, ...)
                    local file, line = caller_loc(3)
                    emit_record({
                        op = key,
                        extra = { ... },
                        file = file,
                        line = line,
                    })
                end,
            })
        end
    end,
})

local ccb_mod = {
    platform_version = 1,
    content = content,
    runtime = make_noop(),
    services = make_noop(),
    dialogue = make_noop(),
    tasks = make_noop(),
    state = make_noop(),
    presentation = make_noop(),
    _hooks_native = make_noop(),
    ModDefinition = function(opts) return opts end,
}

package.loaded["ccb"] = ccb_mod
package.loaded["ccb_hooks"] = make_noop()

local orig_package_path = package.path
local keep_loaded = {
    ccb = true, ccb_hooks = true, string = true, table = true, math = true,
    io = true, os = true, debug = true, package = true, coroutine = true,
    utf8 = true, _G = true,
}

local function set_mod_root(rel_dir)
    local base = ccb_root .. "/" .. rel_dir
    local lua_std = ccb_root .. "/data/lua"
    for k in pairs(package.loaded) do
        if not keep_loaded[k] then
            package.loaded[k] = nil
        end
    end
    package.path = table.concat({
        base .. "/?.lua",
        base .. "/?/init.lua",
        lua_std .. "/?.lua",
        lua_std .. "/?/init.lua",
        orig_package_path,
    }, ";")
end

for rel in io.lines() do
    if rel:sub(1, 6) == "@ROOT:" then
        set_mod_root(rel:sub(7))
    elseif rel ~= "" then
        local full = ccb_root .. "/" .. rel
        local fn, err = loadfile(full)
        if not fn then
            io.stderr:write("LOAD ERR [" .. rel .. "]: " .. tostring(err) .. "\n")
            os.exit(1)
        end
        local ok, rerr = xpcall(fn, debug.traceback)
        if not ok then
            io.stderr:write("EXEC ERR [" .. rel .. "]: " .. tostring(rerr) .. "\n")
            os.exit(1)
        end
    end
end
out:flush()

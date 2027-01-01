import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { argon2id } from "npm:@noble/hashes@2.4.0/argon2.js";

const ARGON_OPTIONS = {
  t: 3,
  m: 65_536,
  p: 1,
  dkLen: 32,
  maxmem: 70 * 1024 * 1024,
};
const MAX_BODY_BYTES = 16 * 1024;
const PIN_PATTERN = /^\d{4,8}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const allowedHeaders = "authorization, x-client-info, apikey, content-type";
const allowedMethods = "POST, OPTIONS";

class PublicError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function failDb(operation: string, error: { code?: string } | null): void {
  if (!error) return;
  console.error(
    `[tracker] database operation failed: ${operation}; code=${
      error.code || "unknown"
    }`,
  );
  throw new PublicError("Request failed.", 500);
}

function checked<T>(
  operation: string,
  result: { data: T; error: { code?: string } | null },
): T {
  failDb(operation, result.error);
  return result.data;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new PublicError(`${name} must be an object.`);
  return value;
}

function requireKeys(
  value: Record<string, unknown>,
  allowed: string[],
  name: string,
): void {
  const unexpected = Object.keys(value).find((key) => !allowed.includes(key));
  if (unexpected) {
    throw new PublicError(`${name} contains an unsupported field.`);
  }
}

function requireString(
  value: unknown,
  name: string,
  min: number,
  max: number,
): string {
  if (typeof value !== "string" || value.length < min || value.length > max) {
    throw new PublicError(
      `${name} must be between ${min} and ${max} characters.`,
    );
  }
  return value;
}

function requirePin(value: unknown, name = "PIN"): string {
  if (typeof value !== "string" || !PIN_PATTERN.test(value)) {
    throw new PublicError(`${name} must contain 4 to 8 digits.`);
  }
  return value;
}

function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") {
    throw new PublicError(`${name} must be true or false.`);
  }
  return value;
}

function requireDate(value: unknown, name: string): string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    throw new PublicError(`${name} must be a valid YYYY-MM-DD date.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value
  ) {
    throw new PublicError(`${name} must be a valid YYYY-MM-DD date.`);
  }
  return value;
}

function validateOptionalTimestamp(
  record: Record<string, unknown>,
  field: string,
): void {
  const value = record[field];
  if (value === undefined) return;
  if (
    typeof value !== "string" ||
    value.length > 40 ||
    !Number.isFinite(Date.parse(value))
  ) {
    throw new PublicError(`${field} must be a valid timestamp.`);
  }
}

function validateOptionalIdentifier(
  value: unknown,
  pattern: RegExp,
  name: string,
): void {
  if (
    value !== undefined && (typeof value !== "string" || !pattern.test(value))
  ) {
    throw new PublicError(`${name} is invalid.`);
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function fromHex(value: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) {
    console.error("[tracker] stored PIN salt has an invalid encoding");
    throw new PublicError("Request failed.", 500);
  }
  return Uint8Array.from(
    value.match(/.{2}/g) || [],
    (byte) => Number.parseInt(byte, 16),
  );
}

function secureEqual(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  let mismatch = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);
  for (let i = 0; i < length; i++) {
    mismatch |= (leftBytes[i] || 0) ^ (rightBytes[i] || 0);
  }
  return mismatch === 0;
}

async function digestHex(value: string): Promise<string> {
  return toHex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );
}

function hashPin(pin: string, salt: Uint8Array): string {
  return toHex(argon2id(pin, salt, ARGON_OPTIONS));
}

function newSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

function getAllowedOrigins(): Set<string> {
  const configured = (Deno.env.get("APP_ORIGINS") || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const localDevelopment = Deno.env.get("APP_ENV") === "production" ? [] : [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
  ];
  return new Set([...configured, ...localDevelopment]);
}

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Headers": allowedHeaders,
    "Access-Control-Allow-Methods": allowedMethods,
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  });
  if (origin && getAllowedOrigins().has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function json(body: unknown, status: number, headers: Headers): Response {
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function requireToken(value: unknown): string {
  if (typeof value !== "string" || !TOKEN_PATTERN.test(value)) {
    throw new PublicError("Authorisation required.", 401);
  }
  return value;
}

function validateSchedule(value: unknown): number[] {
  if (
    !Array.isArray(value) || value.length < 1 || value.length > 7 ||
    value.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
    new Set(value).size !== value.length
  ) {
    throw new PublicError("Schedule must contain one or more unique weekdays.");
  }
  return value as number[];
}

function validateActionBody(
  action: string,
  body: Record<string, unknown>,
): void {
  const common = ["action"];
  if (action === "pin-status") requireKeys(body, common, "Request");
  else if (action === "setup-pin") {
    requireKeys(body, [...common, "pin", "setupSecret"], "Request");
    requirePin(body.pin);
    requireString(body.setupSecret, "Setup secret", 32, 512);
  } else if (action === "verify-pin") {
    requireKeys(body, [...common, "pin"], "Request");
    requirePin(body.pin);
  } else if (action === "fetch") {
    requireKeys(body, [...common, "token"], "Request");
    requireToken(body.token);
  } else if (action === "change-pin") {
    requireKeys(body, [...common, "token", "currentPin", "nextPin"], "Request");
    requireToken(body.token);
    requirePin(body.currentPin, "Current PIN");
    requirePin(body.nextPin, "New PIN");
  } else if (action === "lock") {
    requireKeys(body, [...common, "token"], "Request");
    requireToken(body.token);
  } else if (action === "save-habit") {
    requireKeys(body, [...common, "token", "habit"], "Request");
    requireToken(body.token);
    const habit = requireRecord(body.habit, "Habit");
    requireKeys(habit, [
      "id",
      "name",
      "description",
      "schedule_days",
      "is_archived",
      "created_at",
      "updated_at",
    ], "Habit");
    if (
      habit.id !== undefined &&
      (typeof habit.id !== "string" ||
        (!UUID_PATTERN.test(habit.id) &&
          !/^local-[0-9a-f-]{36}$/i.test(habit.id)))
    ) {
      throw new PublicError("Habit ID is invalid.");
    }
    validateOptionalTimestamp(habit, "created_at");
    validateOptionalTimestamp(habit, "updated_at");
    if (
      typeof habit.name !== "string" || habit.name.trim().length < 1 ||
      habit.name.trim().length > 100
    ) {
      throw new PublicError("Habit name must be between 1 and 100 characters.");
    }
    if (
      habit.description !== undefined &&
      (typeof habit.description !== "string" || habit.description.length > 1000)
    ) {
      throw new PublicError(
        "Habit description must be 1000 characters or fewer.",
      );
    }
    validateSchedule(habit.schedule_days);
    if (habit.is_archived !== undefined) {
      requireBoolean(habit.is_archived, "is_archived");
    }
  } else if (action === "delete-habit") {
    requireKeys(body, [...common, "token", "id"], "Request");
    requireToken(body.token);
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id)) {
      throw new PublicError("Habit ID is invalid.");
    }
  } else if (action === "save-log") {
    requireKeys(body, [...common, "token", "log"], "Request");
    requireToken(body.token);
    const log = requireRecord(body.log, "Log");
    requireKeys(log, [
      "id",
      "habit_id",
      "log_date",
      "status",
      "completed_at",
      "created_at",
      "updated_at",
    ], "Log");
    validateOptionalIdentifier(
      log.id,
      /^(?:[0-9a-f-]{36}|local-[a-z0-9-]{1,100})$/i,
      "Log ID",
    );
    validateOptionalTimestamp(log, "created_at");
    validateOptionalTimestamp(log, "updated_at");
    if (typeof log.habit_id !== "string" || !UUID_PATTERN.test(log.habit_id)) {
      throw new PublicError("Habit ID is invalid.");
    }
    requireDate(log.log_date, "Log date");
    if (!["pending", "completed", "missed"].includes(String(log.status))) {
      throw new PublicError("Log status is invalid.");
    }
    if (
      log.completed_at !== undefined && log.completed_at !== null &&
      (typeof log.completed_at !== "string" ||
        !Number.isFinite(Date.parse(log.completed_at)))
    ) {
      throw new PublicError("completed_at must be a valid timestamp.");
    }
  } else if (action === "save-reflection") {
    requireKeys(body, [...common, "token", "reflection"], "Request");
    requireToken(body.token);
    const reflection = requireRecord(body.reflection, "Reflection");
    requireKeys(reflection, [
      "id",
      "reflection_date",
      "went_well",
      "improvement",
      "mood",
      "tomorrow_focus",
      "created_at",
      "updated_at",
    ], "Reflection");
    validateOptionalIdentifier(reflection.id, UUID_PATTERN, "Reflection ID");
    validateOptionalTimestamp(reflection, "created_at");
    validateOptionalTimestamp(reflection, "updated_at");
    requireDate(reflection.reflection_date, "Reflection date");
    for (
      const field of ["went_well", "improvement", "mood", "tomorrow_focus"]
    ) {
      const max = field === "mood" ? 100 : 10_000;
      if (
        reflection[field] !== undefined &&
        (typeof reflection[field] !== "string" ||
          reflection[field].length > max)
      ) {
        throw new PublicError(`${field} must be ${max} characters or fewer.`);
      }
    }
  } else if (action === "save-settings") {
    requireKeys(body, [...common, "token", "settings"], "Request");
    requireToken(body.token);
    const settings = requireRecord(body.settings, "Settings");
    requireKeys(settings, [
      "id",
      "reminder_enabled",
      "reminder_time",
      "theme",
      "created_at",
      "updated_at",
    ], "Settings");
    if (settings.id !== undefined && settings.id !== 1) {
      throw new PublicError("Settings ID is invalid.");
    }
    validateOptionalTimestamp(settings, "created_at");
    validateOptionalTimestamp(settings, "updated_at");
    requireBoolean(settings.reminder_enabled, "reminder_enabled");
    if (
      typeof settings.reminder_time !== "string" ||
      !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(settings.reminder_time)
    ) {
      throw new PublicError("Reminder time must be a valid 24-hour time.");
    }
    if (!["warm", "sage", "dark"].includes(String(settings.theme))) {
      throw new PublicError("Theme is invalid.");
    }
  } else {
    throw new PublicError("Unknown action.");
  }
}

function validateConfiguredSecret(provided: string): void {
  const expected = Deno.env.get("TRACKER_SETUP_SECRET");
  if (!expected || expected.length < 32) {
    console.error("[tracker] setup secret is missing or too short");
    throw new PublicError("Initial PIN setup is not configured.", 503);
  }
  if (!secureEqual(provided, expected)) {
    throw new PublicError("Setup secret is invalid.", 403);
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);
  const allowedOrigins = getAllowedOrigins();
  if (origin && !allowedOrigins.has(origin)) {
    return json({ error: "Origin not allowed." }, 403, headers);
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, headers);
  }
  if (
    !req.headers.get("content-type")?.toLowerCase().startsWith(
      "application/json",
    )
  ) {
    return json(
      { error: "Content-Type must be application/json." },
      415,
      headers,
    );
  }

  try {
    const contentLength = Number(req.headers.get("content-length") || "0");
    if (contentLength > MAX_BODY_BYTES) {
      throw new PublicError("Request is too large.", 413);
    }
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
      throw new PublicError("Request is too large.", 413);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new PublicError("Request body must be valid JSON.");
    }
    const body = requireRecord(parsed, "Request");
    if (typeof body.action !== "string") {
      throw new PublicError("Action is required.");
    }
    const action = body.action;
    validateActionBody(action, body);

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) {
      console.error(
        "[tracker] required Supabase function environment is missing",
      );
      throw new PublicError("Service is not configured.", 503);
    }
    const supabase = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    if (action === "pin-status") {
      const result = await supabase.from("app_access").select("id").eq("id", 1)
        .maybeSingle();
      const access = checked("read PIN status", result);
      return json({ configured: Boolean(access) }, 200, headers);
    }

    if (action === "setup-pin") {
      validateConfiguredSecret(body.setupSecret as string);
      const pin = body.pin as string;
      const salt = newSalt();
      const pinHash = hashPin(pin, salt);
      const result = await supabase.rpc("setup_pin_once", {
        p_pin_hash: pinHash,
        p_pin_salt: toHex(salt),
      });
      if (!checked("initialize PIN", result)) {
        throw new PublicError("PIN has already been configured.", 409);
      }
      return json({ ok: true }, 200, headers);
    }

    if (action === "verify-pin") {
      const pin = body.pin as string;
      const result = await supabase.rpc("begin_pin_attempt");
      const attempt = checked("reserve PIN attempt", result) as {
        configured: boolean;
        blocked: boolean;
        attempt_number?: number;
        pin_hash?: string;
        pin_salt?: string | null;
        hash_algorithm?: string;
        session_version?: number;
      };
      if (!attempt?.configured) {
        throw new PublicError("PIN is not configured.", 409);
      }
      if (attempt.blocked) {
        throw new PublicError("Too many attempts. Try again later.", 429);
      }

      let verified = false;
      if (attempt.hash_algorithm === "argon2id" && attempt.pin_salt) {
        verified = secureEqual(
          hashPin(pin, fromHex(attempt.pin_salt)),
          attempt.pin_hash || "",
        );
      } else if (attempt.hash_algorithm === "sha256-legacy") {
        verified = secureEqual(await digestHex(pin), attempt.pin_hash || "");
      }
      if (!verified) {
        const remaining = Math.max(0, 5 - Number(attempt.attempt_number || 0));
        throw new PublicError(
          remaining === 0
            ? "Too many attempts. Try again in 15 minutes."
            : "Invalid PIN.",
          401,
        );
      }

      if (attempt.hash_algorithm === "sha256-legacy") {
        const salt = newSalt();
        const upgraded = await supabase.rpc("upgrade_legacy_pin", {
          p_expected_hash: attempt.pin_hash,
          p_pin_hash: hashPin(pin, salt),
          p_pin_salt: toHex(salt),
        });
        if (!checked("upgrade legacy PIN hash", upgraded)) {
          throw new PublicError(
            "PIN verification failed. Please try again.",
            409,
          );
        }
      }

      if (attempt.hash_algorithm !== "sha256-legacy") {
        const reset = await supabase.rpc("reset_pin_attempts", {
          p_expected_hash: attempt.pin_hash,
        });
        if (!checked("reset PIN attempts", reset)) {
          throw new PublicError(
            "PIN verification failed. Please try again.",
            409,
          );
        }
      }

      const rawToken = toHex(crypto.getRandomValues(new Uint8Array(32)));
      const tokenHash = await digestHex(rawToken);
      const created = await supabase.rpc("create_access_session", {
        p_token_hash: tokenHash,
        p_expected_version: attempt.session_version,
      });
      if (!checked("create access session", created)) {
        throw new PublicError(
          "PIN verification failed. Please try again.",
          409,
        );
      }
      return json({ token: rawToken }, 200, headers);
    }

    const token = requireToken(body.token);
    const tokenHash = await digestHex(token);
    const validSession = await supabase.rpc("validate_access_session", {
      p_token_hash: tokenHash,
    });
    if (!checked("validate access session", validSession)) {
      throw new PublicError("Session expired.", 401);
    }

    if (action === "change-pin") {
      const attemptResult = await supabase.rpc("begin_pin_attempt");
      const attempt = checked("reserve PIN change attempt", attemptResult) as {
        configured: boolean;
        blocked: boolean;
        attempt_number?: number;
        pin_hash?: string;
        pin_salt?: string | null;
        hash_algorithm?: string;
      };
      if (!attempt?.configured) {
        throw new PublicError("PIN is not configured.", 409);
      }
      if (attempt.blocked) {
        throw new PublicError("Too many attempts. Try again later.", 429);
      }
      let verified = false;
      if (attempt.hash_algorithm === "argon2id" && attempt.pin_salt) {
        verified = secureEqual(
          hashPin(body.currentPin as string, fromHex(attempt.pin_salt)),
          attempt.pin_hash || "",
        );
      } else if (attempt.hash_algorithm === "sha256-legacy") {
        verified = secureEqual(
          await digestHex(body.currentPin as string),
          attempt.pin_hash || "",
        );
      }
      if (!verified) {
        const remaining = Math.max(0, 5 - Number(attempt.attempt_number || 0));
        throw new PublicError(
          remaining === 0
            ? "Too many attempts. Try again in 15 minutes."
            : "Current PIN is incorrect.",
          401,
        );
      }
      const salt = newSalt();
      const changed = await supabase.rpc("change_pin_and_revoke", {
        p_expected_hash: attempt.pin_hash,
        p_pin_hash: hashPin(body.nextPin as string, salt),
        p_pin_salt: toHex(salt),
      });
      if (!checked("change PIN and revoke sessions", changed)) {
        throw new PublicError("PIN change failed. Please try again.", 409);
      }
      return json({ ok: true }, 200, headers);
    }

    if (action === "lock") {
      const result = await supabase.rpc("revoke_access_session", {
        p_token_hash: tokenHash,
      });
      if (!checked("revoke access session", result)) {
        throw new PublicError("Session expired.", 401);
      }
      return json({ ok: true }, 200, headers);
    }

    if (action === "fetch") {
      const [habitsResult, logsResult, reflectionsResult, settingsResult] =
        await Promise.all([
          supabase.from("habits").select("*").order("created_at"),
          supabase.from("habit_logs").select("*").order("log_date"),
          supabase.from("daily_reflections").select("*").order(
            "reflection_date",
          ),
          supabase.from("app_settings").select("*").eq("id", 1).maybeSingle(),
        ]);
      const habits = checked("fetch habits", habitsResult);
      const logs = checked("fetch habit logs", logsResult);
      const reflections = checked("fetch reflections", reflectionsResult);
      const settings = checked("fetch settings", settingsResult);
      return json({ habits, logs, reflections, settings }, 200, headers);
    }

    if (action === "save-habit") {
      const habit = body.habit as Record<string, unknown>;
      const payload = {
        name: (habit.name as string).trim(),
        description: (habit.description as string | undefined) || "",
        schedule_days: validateSchedule(habit.schedule_days),
        is_archived: habit.is_archived === undefined
          ? false
          : habit.is_archived as boolean,
        updated_at: new Date().toISOString(),
      };
      const id = habit.id as string | undefined;
      const result = id && UUID_PATTERN.test(id)
        ? await supabase.from("habits").update(payload).eq("id", id).select()
          .single()
        : await supabase.from("habits").insert(payload).select().single();
      const saved = checked("save habit", result);
      return json({ habit: saved }, 200, headers);
    }

    if (action === "delete-habit") {
      const result = await supabase.from("habits").delete().eq(
        "id",
        body.id as string,
      );
      checked("delete habit", result);
      return json({ ok: true }, 200, headers);
    }

    if (action === "save-log") {
      const log = body.log as Record<string, unknown>;
      const payload = {
        habit_id: log.habit_id as string,
        log_date: log.log_date as string,
        status: log.status as string,
        completed_at: log.status === "completed"
          ? new Date().toISOString()
          : null,
        updated_at: new Date().toISOString(),
      };
      const result = await supabase.from("habit_logs").upsert(payload, {
        onConflict: "habit_id,log_date",
      }).select().single();
      return json({ log: checked("save habit log", result) }, 200, headers);
    }

    if (action === "save-reflection") {
      const reflection = body.reflection as Record<string, unknown>;
      const payload = {
        reflection_date: reflection.reflection_date as string,
        went_well: reflection.went_well as string || "",
        improvement: reflection.improvement as string || "",
        mood: reflection.mood as string || "",
        tomorrow_focus: reflection.tomorrow_focus as string || "",
        updated_at: new Date().toISOString(),
      };
      const result = await supabase.from("daily_reflections").upsert(payload, {
        onConflict: "reflection_date",
      }).select().single();
      return json(
        { reflection: checked("save reflection", result) },
        200,
        headers,
      );
    }

    if (action === "save-settings") {
      const settings = body.settings as Record<string, unknown>;
      const payload = {
        id: 1,
        reminder_enabled: settings.reminder_enabled as boolean,
        reminder_time: settings.reminder_time as string,
        theme: settings.theme as string,
        updated_at: new Date().toISOString(),
      };
      const result = await supabase.from("app_settings").upsert(payload)
        .select().single();
      return json({ settings: checked("save settings", result) }, 200, headers);
    }

    throw new PublicError("Unknown action.");
  } catch (error) {
    if (error instanceof PublicError) {
      return json({ error: error.message }, error.status, headers);
    }
    console.error("[tracker] unhandled request failure");
    return json({ error: "Request failed." }, 500, headers);
  }
});

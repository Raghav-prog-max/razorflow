/** One JSON object per line: greppable locally, parseable by any log pipeline. */
type Level = "debug" | "info" | "warn" | "error";

const quiet = process.env.NODE_ENV === "test";

function write(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  if (quiet && level !== "error") return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields });
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (msg: string, f?: Record<string, unknown>) => write("debug", msg, f),
  info: (msg: string, f?: Record<string, unknown>) => write("info", msg, f),
  warn: (msg: string, f?: Record<string, unknown>) => write("warn", msg, f),
  error: (msg: string, f?: Record<string, unknown>) => write("error", msg, f),
};

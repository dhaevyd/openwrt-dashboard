const IS_PROD = process.env.NODE_ENV === "production";

type Level = "info" | "warn" | "error" | "debug";

type Fields = Record<string, unknown>;

function emit(level: Level, msg: string, fields?: Fields) {
  if (level === "debug" && IS_PROD) return;

  if (IS_PROD) {
    // JSON lines — parseable by Loki, CloudWatch, Datadog, etc.
    process.stdout.write(
      JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields }) + "\n",
    );
  } else {
    const color = { info: "\x1b[36m", warn: "\x1b[33m", error: "\x1b[31m", debug: "\x1b[90m" }[level];
    const reset = "\x1b[0m";
    const extra = fields && Object.keys(fields).length
      ? "  " + Object.entries(fields).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ")
      : "";
    console.log(`${color}[${level.toUpperCase()}]${reset} ${msg}${extra}`);
  }
}

export const log = {
  info:  (msg: string, fields?: Fields) => emit("info",  msg, fields),
  warn:  (msg: string, fields?: Fields) => emit("warn",  msg, fields),
  error: (msg: string, fields?: Fields) => emit("error", msg, fields),
  debug: (msg: string, fields?: Fields) => emit("debug", msg, fields),
};

type Level = "debug" | "info" | "warn" | "error";

// Messages are static event labels. Never serialize provider responses, errors,
// user input, request bodies, headers, IDs or stack traces.
function write(level: Level, event: string, context?: unknown) {
    if (level === "debug" && process.env.NODE_ENV === "production") return;
    const fields: Record<string, number | string> = {};
    if (context && typeof context === "object") {
        const { status, code } = context as Record<string, unknown>;
        if (typeof status === "number" && Number.isInteger(status)) fields.status = status;
        if (typeof code === "string" && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code)) fields.code = code;
    }
    console[level](event, fields);
}

export const logger = {
    debug: write.bind(null, "debug"),
    info: write.bind(null, "info"),
    warn: write.bind(null, "warn"),
    error: write.bind(null, "error"),
};

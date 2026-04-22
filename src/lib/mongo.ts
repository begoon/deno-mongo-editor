// Types + helpers for the Svelte client. The server encodes ObjectId _ids
// as {$oid: "<hex>"} (extended-JSON-style) so the client can round-trip
// them over the JSON API.

export type MongoId = string | number | boolean | { $oid: string };

export interface MongoDoc {
    id: MongoId;
    idDisplay: string;
    body: Record<string, unknown>;
}

export function displayId(id: MongoId): string {
    if (typeof id === "object" && id !== null && "$oid" in id) return id.$oid;
    return String(id);
}

/** Compare two MongoIds for equality (deep-enough — ObjectId has only $oid). */
export function idsEqual(a: MongoId, b: MongoId): boolean {
    if (typeof a === "object" && typeof b === "object" && a && b) {
        return "$oid" in a && "$oid" in b && a.$oid === b.$oid;
    }
    return a === b;
}

/** Parse a user-entered _id string. Empty → null (meaning "let Mongo assign"). */
export function parseIdInput(raw: string): MongoId | null | "invalid" {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (trimmed.startsWith("{")) {
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === "object" && typeof parsed.$oid === "string") {
                return { $oid: parsed.$oid };
            }
            return "invalid";
        } catch {
            return "invalid";
        }
    }
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    return trimmed;
}

export function parseJsonObject(raw: string): Record<string, unknown> | null {
    const trimmed = raw.trim();
    if (trimmed === "") return {};
    try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return null;
    } catch {
        return null;
    }
}

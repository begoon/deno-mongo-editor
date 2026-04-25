// MongoDB "registry" editor. Serves three UIs over the same collection:
//   /          htmx SPA (templates in site/templates/)
//   /svelte    pre-built Svelte SPA (single file at site/svelte.html)
//   /vanjs     no-build VanJS SPA   (single file at vanjs/vanjs.html, CDN-loaded)
//   /api/docs  JSON list used by the Svelte / VanJS clients
//   /api/doc   JSON upsert (POST) / delete (DELETE)
// Run locally: deno task dev
// Deploy:      Deno Deploy, with MONGODB_URI set in the project env.

import { type Document, MongoClient, ObjectId } from "mongodb";

const COLLECTION_NAME = "registry";

type MongoId = string | number | boolean | ObjectId;

interface Entry {
    id: MongoId;
    doc: Record<string, unknown>; // full document, including _id
}

const MONGODB_URI = Deno.env.get("MONGODB_URI");
if (!MONGODB_URI) throw new Error("MONGODB_URI is not set");
// The driver lazily opens the pool on first operation, so no await needed here.
const collection = new MongoClient(MONGODB_URI).db().collection<Document>(COLLECTION_NAME);

// --- _id encoding --------------------------------------------------------
// _ids can be ObjectId, string, number, or boolean. We transport them as
// JSON tokens, using the {"$oid": "..."} convention for ObjectId so round
// trips preserve type.

function idToJsonable(id: unknown): unknown {
    if (id instanceof ObjectId) return { $oid: id.toHexString() };
    return id;
}

function jsonableToId(v: unknown): MongoId | null {
    if (v && typeof v === "object" && "$oid" in (v as Record<string, unknown>)) {
        const hex = (v as { $oid: unknown }).$oid;
        if (typeof hex === "string" && ObjectId.isValid(hex)) return new ObjectId(hex);
        return null;
    }
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
    return null;
}

function displayId(id: MongoId): string {
    if (id instanceof ObjectId) return id.toHexString();
    return String(id);
}

function encodeId(id: MongoId): string {
    return encodeURIComponent(JSON.stringify(idToJsonable(id)));
}

function decodeId(token: string | null): MongoId | null {
    if (!token) return null;
    try {
        return jsonableToId(JSON.parse(decodeURIComponent(token)));
    } catch {
        return null;
    }
}

// Parse a user-entered _id from the create form. Empty = "auto" (let Mongo
// assign an ObjectId). Numbers and booleans are recognised by exact literal.
function parseIdInput(raw: string): MongoId | null | "auto" {
    const trimmed = raw.trim();
    if (trimmed === "") return "auto";
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (trimmed.startsWith("{")) {
        try {
            return jsonableToId(JSON.parse(trimmed));
        } catch {
            return null;
        }
    }
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    return trimmed;
}

// --- document body helpers ----------------------------------------------

function docBody(doc: Record<string, unknown>): Record<string, unknown> {
    const { _id: _omit, ...rest } = doc;
    return rest;
}

// Stringify with ObjectId rendered as its hex (for display in the htmx UI).
function stringifyValue(value: unknown, pretty = false): string {
    const replacer = (_k: string, v: unknown) => (v instanceof ObjectId ? v.toHexString() : v);
    return pretty ? JSON.stringify(value, replacer, 2) : JSON.stringify(value, replacer);
}

// Parse a value submitted from the edit/create form. Must be a JSON object.
function parseValueInput(raw: string): Record<string, unknown> | null {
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

const ESC_MAP: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};
function esc(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ESC_MAP[c]);
}

// --- data access --------------------------------------------------------

async function listEntries(): Promise<Entry[]> {
    const docs = await collection.find({}).toArray();
    return docs.map((d) => ({ id: d._id as MongoId, doc: d as Record<string, unknown> }));
}

async function findEntry(id: MongoId): Promise<Entry | null> {
    const doc = await collection.findOne({ _id: id as Document["_id"] });
    if (!doc) return null;
    return { id: doc._id as MongoId, doc: doc as Record<string, unknown> };
}

function filterEntries(entries: Entry[], query: string): Entry[] {
    const q = query.trim().toLowerCase();
    if (q === "") return entries;
    return entries.filter((e) => {
        const idStr = displayId(e.id).toLowerCase();
        const bodyStr = stringifyValue(docBody(e.doc)).toLowerCase();
        return idStr.includes(q) || bodyStr.includes(q);
    });
}

// --- HTML rendering (htmx) ----------------------------------------------

function loadTmpl(name: string): string {
    return Deno.readTextFileSync(new URL(`./site/templates/${name}.html`, import.meta.url));
}

const TMPL = {
    page: loadTmpl("page"),
    row: loadTmpl("row"),
    editRow: loadTmpl("edit-row"),
    editInput: loadTmpl("edit-input"),
    editTextarea: loadTmpl("edit-textarea"),
    tbody: loadTmpl("tbody"),
    tbodyEmpty: loadTmpl("tbody-empty"),
    createForm: loadTmpl("create-form"),
    createButton: loadTmpl("create-button"),
};

// {{name}} substitution. Callers must pre-escape untrusted strings.
function render(tmpl: string, vars: Record<string, string> = {}): string {
    return tmpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}

function renderRow(entry: Entry): string {
    const body = docBody(entry.doc);
    return render(TMPL.row, {
        idToken: encodeId(entry.id),
        idText: esc(displayId(entry.id)),
        valText: esc(stringifyValue(body)),
    });
}

function renderEditRow(entry: Entry): string {
    const body = docBody(entry.doc);
    const raw = stringifyValue(body, true);
    const input = render(TMPL.editTextarea, { value: esc(raw) });
    return render(TMPL.editRow, {
        idToken: encodeId(entry.id),
        idText: esc(displayId(entry.id)),
        idJson: esc(JSON.stringify(idToJsonable(entry.id))),
        input,
    });
}

function renderTbody(entries: Entry[], oob = false): string {
    const oobAttr = oob ? ' hx-swap-oob="outerHTML"' : "";
    const body =
        entries.length === 0
            ? render(TMPL.tbodyEmpty, { oobAttr })
            : render(TMPL.tbody, { oobAttr, rows: entries.map(renderRow).join("") });
    return oob ? `<template>${body}</template>` : body;
}

function renderCreateForm(error?: string, idVal = "", valueVal = ""): string {
    const errorLine = error ? `<p class="mb-2 text-sm text-red-700">${esc(error)}</p>` : "";
    return render(TMPL.createForm, {
        errorLine,
        idVal: esc(idVal),
        valueVal: esc(valueVal),
    });
}

function renderCreateSlot(open: boolean): string {
    return open ? renderCreateForm() : TMPL.createButton;
}

function renderPage(entries: Entry[]): string {
    return render(TMPL.page, {
        createSlot: renderCreateSlot(false),
        tbody: renderTbody(entries),
    });
}

// --- SPA bundles ---------------------------------------------------------
// Svelte is pre-built into a single HTML at site/svelte.html.
// VanJS needs no build — vanjs/vanjs.html is served as-is (Tailwind + VanJS via CDN).

const _bundleCache = new Map<string, string | null>();
function loadStatic(relPath: string): string | null {
    if (_bundleCache.has(relPath)) return _bundleCache.get(relPath)!;
    let content: string | null;
    try {
        content = Deno.readTextFileSync(new URL(`./${relPath}`, import.meta.url));
    } catch {
        content = null;
    }
    _bundleCache.set(relPath, content);
    return content;
}

const NOT_BUILT_HTML = `<!doctype html><meta charset="utf-8"><title>Not built</title>
<p style="font-family:sans-serif;padding:2rem">
The Svelte bundle has not been built yet. Run <code>npm install &amp;&amp; npm run build</code>
and then reload this page.</p>`;

// --- HTTP ---------------------------------------------------------------

function html(body: string, status = 200): Response {
    return new Response(body, {
        status,
        headers: { "content-type": "text/html; charset=utf-8" },
    });
}

function json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json" },
    });
}

interface ApiDoc {
    id?: unknown; // encoded _id (primitive or {$oid}); omit when auto === true
    auto?: boolean; // when true, let Mongo assign an ObjectId
    body?: unknown; // document body (JSON object, no _id)
}

function entryToApi(e: Entry): { id: unknown; idDisplay: string; body: Record<string, unknown> } {
    return {
        id: idToJsonable(e.id),
        idDisplay: displayId(e.id),
        body: JSON.parse(stringifyValue(docBody(e.doc))),
    };
}

async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;
    const method = req.method;

    if (method === "GET" && pathname === "/") {
        const entries = await listEntries();
        return html(renderPage(entries));
    }

    if (method === "GET" && (pathname === "/svelte" || pathname === "/svelte/")) {
        const body = loadStatic("site/svelte.html");
        return html(body ?? NOT_BUILT_HTML);
    }

    if (method === "GET" && (pathname === "/vanjs" || pathname === "/vanjs/")) {
        const body = loadStatic("vanjs/vanjs.html");
        return html(body ?? "vanjs.html missing");
    }

    // --- htmx fragments ---

    if (method === "GET" && pathname === "/rows") {
        const q = url.searchParams.get("q") ?? "";
        const entries = filterEntries(await listEntries(), q);
        return html(renderTbody(entries));
    }

    if (method === "GET" && pathname === "/create") {
        return html(renderCreateSlot(true));
    }

    if (method === "GET" && pathname === "/create/cancel") {
        return html(renderCreateSlot(false));
    }

    if (method === "GET" && pathname === "/edit") {
        const id = decodeId(url.searchParams.get("k"));
        if (id === null) return html("bad id", 400);
        const entry = await findEntry(id);
        if (!entry) return html("not found", 404);
        return html(renderEditRow(entry));
    }

    if (method === "GET" && pathname === "/row") {
        const id = decodeId(url.searchParams.get("k"));
        if (id === null) return html("bad id", 400);
        const entry = await findEntry(id);
        if (!entry) return html("", 200);
        return html(renderRow(entry));
    }

    if (method === "POST" && pathname === "/entry") {
        const form = await req.formData();
        const idRaw = String(form.get("id") ?? "");
        const valRaw = String(form.get("value") ?? "");
        let id: MongoId | null;
        try {
            id = jsonableToId(JSON.parse(idRaw));
        } catch {
            id = null;
        }
        if (id === null) return html("bad id", 400);
        const value = parseValueInput(valRaw);
        if (!value) return html("value must be a JSON object", 400);
        await collection.replaceOne({ _id: id as Document["_id"] }, { _id: id, ...value } as Document, {
            upsert: true,
        });
        return html(renderRow({ id, doc: { _id: id, ...value } }));
    }

    if (method === "POST" && pathname === "/new") {
        const form = await req.formData();
        const idRaw = String(form.get("id") ?? "");
        const valRaw = String(form.get("value") ?? "");
        const parsedId = parseIdInput(idRaw);
        if (parsedId === null) {
            return html(renderCreateForm("Invalid _id.", idRaw, valRaw));
        }
        const value = parseValueInput(valRaw);
        if (!value) {
            return html(renderCreateForm("Value must be a JSON object.", idRaw, valRaw));
        }
        const toInsert: Document =
            parsedId === "auto" ? (value as Document) : ({ _id: parsedId, ...value } as Document);
        try {
            await collection.insertOne(toInsert);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return html(renderCreateForm(`Insert failed: ${msg}`, idRaw, valRaw));
        }
        const entries = await listEntries();
        return html(renderCreateSlot(false) + renderTbody(entries, true));
    }

    if (method === "DELETE" && pathname === "/entry") {
        const id = decodeId(url.searchParams.get("k"));
        if (id === null) return html("bad id", 400);
        await collection.deleteOne({ _id: id as Document["_id"] });
        return html("");
    }

    // --- JSON API (Svelte client) ---

    if (method === "GET" && pathname === "/api/docs") {
        const entries = await listEntries();
        return json(entries.map(entryToApi));
    }

    if (pathname === "/api/doc" && (method === "POST" || method === "DELETE")) {
        const body = (await req.json().catch(() => null)) as ApiDoc | null;
        if (!body) return json({ error: "Invalid JSON body" }, 400);

        if (method === "DELETE") {
            const id = jsonableToId(body.id);
            if (id === null) return json({ error: "Invalid id" }, 400);
            await collection.deleteOne({ _id: id as Document["_id"] });
            return json({ ok: true });
        }

        // POST — upsert. If auto, insert with no _id (Mongo assigns one).
        const value = body.body;
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            return json({ error: "body must be a JSON object" }, 400);
        }
        if (body.auto) {
            const { insertedId } = await collection.insertOne(value as Document);
            return json({ ok: true, id: idToJsonable(insertedId) });
        }
        const id = jsonableToId(body.id);
        if (id === null) return json({ error: "Invalid id" }, 400);
        await collection.replaceOne(
            { _id: id as Document["_id"] },
            { _id: id, ...(value as Record<string, unknown>) } as Document,
            { upsert: true },
        );
        return json({ ok: true, id: idToJsonable(id) });
    }

    return html("not found", 404);
}

const port = Number(Deno.env.get("PORT") ?? 8000);
Deno.serve({ port }, handle);

<script lang="ts">
    import {
        type MongoDoc,
        type MongoId,
        displayId,
        idsEqual,
        parseIdInput,
        parseJsonObject,
    } from "$lib/mongo";

    let {
        docs,
        onChange,
        timedFetch,
    }: {
        docs: MongoDoc[];
        onChange: () => Promise<void>;
        timedFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    } = $props();

    let editingId = $state<MongoId | null>(null);
    let editValue = $state("");
    let editValid = $state(true);

    let search = $state("");
    let filteredDocs = $derived(
        search.trim() === ""
            ? docs
            : docs.filter((d) => {
                  const q = search.trim().toLowerCase();
                  const idStr = d.idDisplay.toLowerCase();
                  const bodyStr = JSON.stringify(d.body).toLowerCase();
                  return idStr.includes(q) || bodyStr.includes(q);
              }),
    );

    let creating = $state(false);
    let newId = $state("");
    let newIdValid = $state(true);
    let newValue = $state("");
    let newValueValid = $state(true);
    let createError = $state("");

    function displayBody(body: Record<string, unknown>): string {
        return JSON.stringify(body);
    }

    function startEdit(doc: MongoDoc) {
        editingId = doc.id;
        editValue = JSON.stringify(doc.body, null, 2);
        editValid = true;
    }

    function onEditInput(raw: string) {
        editValue = raw;
        editValid = parseJsonObject(raw) !== null;
    }

    async function handleSave() {
        if (editingId === null || !editValid) return;
        const body = parseJsonObject(editValue);
        if (!body) return;
        await timedFetch("/api/doc", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: editingId, body }),
        });
        editingId = null;
        await onChange();
    }

    function cancelEdit() {
        editingId = null;
    }

    async function handleDelete(doc: MongoDoc) {
        if (!confirm(`Delete "${doc.idDisplay}"?`)) return;
        await timedFetch("/api/doc", {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: doc.id }),
        });
        await onChange();
    }

    function onNewIdInput(raw: string) {
        newId = raw;
        newIdValid = raw.trim() === "" || parseIdInput(raw) !== "invalid";
    }

    function onNewValueInput(raw: string) {
        newValue = raw;
        newValueValid = parseJsonObject(raw) !== null;
    }

    async function handleCreate() {
        const body = parseJsonObject(newValue);
        if (!body) {
            newValueValid = false;
            return;
        }
        const parsedId = parseIdInput(newId);
        if (parsedId === "invalid") {
            newIdValid = false;
            return;
        }
        const payload = parsedId === null
            ? { auto: true, body }
            : { id: parsedId, body };
        const res = await timedFetch("/api/doc", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
        });
        if (!res.ok) {
            const data = await res.json().catch(() => ({ error: "Insert failed" }));
            createError = data.error ?? "Insert failed";
            return;
        }
        newId = "";
        newValue = "";
        newIdValid = true;
        newValueValid = true;
        createError = "";
        creating = false;
        await onChange();
    }

    function cancelCreate() {
        creating = false;
        newId = "";
        newValue = "";
        newIdValid = true;
        newValueValid = true;
        createError = "";
    }
</script>

<div class="mb-4 flex items-center justify-between">
    <h1 class="text-2xl font-bold">
        MongoDB Editor <span class="text-sm font-normal text-gray-400">svelte · registry</span>
    </h1>
    <div class="flex items-center gap-3">
        <input
            type="text"
            bind:value={search}
            placeholder="Filter..."
            class="rounded border border-gray-300 px-3 py-2 text-sm"
        />
        {#if !creating}
            <button
                onclick={() => (creating = true)}
                class="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
                Create&hellip;
            </button>
        {/if}
    </div>
</div>

{#if creating}
    <div class="mb-4 rounded border border-blue-300 bg-blue-50 p-4">
        {#if createError}
            <p class="mb-2 text-sm text-red-700">{createError}</p>
        {/if}
        <div class="mb-3 flex flex-col gap-3">
            <input
                type="text"
                value={newId}
                oninput={(e) => onNewIdInput(e.currentTarget.value)}
                onkeydown={(e) => e.key === "Escape" && cancelCreate()}
                placeholder={'_id (string, number, or leave blank for auto ObjectId)'}
                class="rounded border px-3 py-2 font-mono text-sm {newIdValid
                    ? 'border-gray-300'
                    : 'border-red-500 bg-red-50'}"
            />
            <textarea
                value={newValue}
                oninput={(e) => onNewValueInput(e.currentTarget.value)}
                onkeydown={(e) => e.key === "Escape" && cancelCreate()}
                rows="6"
                placeholder={'Document JSON (e.g. {"name": "acme", "active": true})'}
                class="rounded border px-3 py-2 font-mono text-sm {newValue === '' || newValueValid
                    ? 'border-gray-300'
                    : 'border-red-500 bg-red-50'}"
            ></textarea>
        </div>
        <div class="flex items-center gap-2">
            <button
                onclick={handleCreate}
                disabled={!newIdValid || !newValueValid || !newValue.trim()}
                class="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
            >
                Save
            </button>
            <button
                onclick={cancelCreate}
                class="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
            >
                Cancel
            </button>
        </div>
    </div>
{/if}

<table class="w-full border-collapse">
    <thead>
        <tr class="border-b border-gray-300 text-left text-sm text-gray-500">
            <th class="w-1/3 py-2 pr-4 font-medium">_id</th>
            <th class="py-2 font-medium">Document</th>
        </tr>
    </thead>
    <tbody>
        {#each filteredDocs as doc (doc.idDisplay)}
            <tr class="group border-b border-gray-100">
                <td class="w-1/3 py-2 pr-4 align-top">
                    <button
                        onclick={() => handleDelete(doc)}
                        class="w-full cursor-pointer text-left font-mono text-sm text-red-700 hover:text-red-900 hover:underline"
                        title="Click to delete"
                    >
                        {doc.idDisplay}
                    </button>
                </td>
                <td class="py-2 align-top">
                    {#if editingId !== null && idsEqual(editingId, doc.id)}
                        <div>
                            <textarea
                                value={editValue}
                                oninput={(e) => onEditInput(e.currentTarget.value)}
                                onkeydown={(e) => e.key === "Escape" && cancelEdit()}
                                rows="10"
                                class="w-full rounded border px-2 py-1 font-mono text-sm {editValid
                                    ? 'border-gray-300'
                                    : 'border-red-500 bg-red-50'}"
                            ></textarea>
                            <div class="mt-1.5 flex gap-2">
                                <button
                                    onclick={handleSave}
                                    disabled={!editValid}
                                    class="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                                >
                                    Save
                                </button>
                                <button
                                    onclick={cancelEdit}
                                    class="rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    {:else}
                        <button
                            onclick={() => startEdit(doc)}
                            class="w-full cursor-pointer text-left font-mono text-sm whitespace-pre-wrap hover:bg-gray-50"
                            title="Click to edit"
                        >
                            {displayBody(doc.body)}
                        </button>
                    {/if}
                </td>
            </tr>
        {/each}
        {#if filteredDocs.length === 0}
            <tr>
                <td colspan="2" class="py-8 text-center text-sm text-gray-400">
                    No documents. Click "Create&hellip;" to add one.
                </td>
            </tr>
        {/if}
    </tbody>
</table>

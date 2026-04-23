<script lang="ts">
    import { onMount } from "svelte";
    import type { MongoDoc } from "$lib/mongo";
    import MongoEditor from "$lib/mongo-editor.svelte";

    let docs = $state<MongoDoc[]>([]);
    let loaded = $state(false);
    let lastLatencyMs = $state<number | null>(null);
    let inFlight = $state(false);

    async function timedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
        inFlight = true;
        const t0 = performance.now();
        try {
            return await fetch(input, init);
        } finally {
            lastLatencyMs = Math.round(performance.now() - t0);
            inFlight = false;
        }
    }

    async function loadDocs() {
        const res = await timedFetch("/api/docs");
        docs = await res.json();
        loaded = true;
    }

    onMount(loadDocs);
</script>

<div class="mx-auto max-w-4xl p-6">
    <div class="mb-2 flex items-center justify-between text-xs">
        <span class="font-mono text-gray-500" title="Round-trip time of the last /api request, measured in the browser">
            {#if inFlight}
                <span class="text-gray-400">backend: …</span>
            {:else if lastLatencyMs !== null}
                backend: {lastLatencyMs} ms
            {/if}
        </span>
        <a href="/" class="text-blue-600 hover:underline">← htmx version</a>
    </div>
    {#if loaded}
        <MongoEditor {docs} {timedFetch} onChange={loadDocs} />
    {:else}
        <p class="text-sm text-gray-400">Loading&hellip;</p>
    {/if}
</div>

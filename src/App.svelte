<script lang="ts">
    import { onMount } from "svelte";
    import type { MongoDoc } from "$lib/mongo";
    import MongoEditor from "$lib/mongo-editor.svelte";

    let docs = $state<MongoDoc[]>([]);
    let loaded = $state(false);

    async function loadDocs() {
        const res = await fetch("/api/docs");
        docs = await res.json();
        loaded = true;
    }

    onMount(loadDocs);
</script>

<div class="mx-auto max-w-4xl p-6">
    <div class="mb-2 text-right">
        <a href="/" class="text-sm text-blue-600 hover:underline">← htmx version</a>
    </div>
    {#if loaded}
        <MongoEditor {docs} onChange={loadDocs} />
    {:else}
        <p class="text-sm text-gray-400">Loading&hellip;</p>
    {/if}
</div>

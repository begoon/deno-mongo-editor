import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
    plugins: [
        tailwindcss(),
        svelte(),
        viteSingleFile({ useRecommendedBuildConfig: false, removeViteModuleLoader: true }),
    ],
    build: {
        outDir: "site",
        emptyOutDir: false,
        assetsInlineLimit: 100_000_000,
        chunkSizeWarningLimit: 100_000_000,
        cssCodeSplit: false,
        rollupOptions: {
            input: resolve(root, "svelte.html"),
            output: {
                inlineDynamicImports: true,
            },
        },
    },
    resolve: {
        alias: {
            $lib: resolve(root, "src/lib"),
        },
    },
});

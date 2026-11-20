/* eslint-disable no-undef */
import { defineConfig } from "vite";
import { resolve } from "path";
import dts from "vite-plugin-dts"; // You'll need to install this

export default defineConfig({
  build: {
    lib: {
      entry: {
        collections: resolve(import.meta.dirname, "src/collections/index.ts"),
        sorting: resolve(import.meta.dirname, "src/sorting/index.ts"),
        index: resolve(import.meta.dirname, "src/index.ts"),
        object: resolve(import.meta.dirname, "src/object/index.ts"),
        dataqueue: resolve(import.meta.dirname, "src/dataqueue/index.ts"),
        strings: resolve(import.meta.dirname, "src/strings/index.ts"),
        mime: resolve(import.meta.dirname, "src/mime/index.ts"),
        base64: resolve(import.meta.dirname, "src/base64/index.ts"),
        promise: resolve(import.meta.dirname, "src/promise/index.ts"),
        dom: resolve(import.meta.dirname, "src/dom/index.ts"),
        i18n: resolve(import.meta.dirname, "src/i18n/index.ts"),
        logger: resolve(import.meta.dirname, "src/logger/index.ts"),
        llm: resolve(import.meta.dirname, "src/llm/index.ts"),
        recurrence: resolve(import.meta.dirname, "src/recurrence/index.ts"),
        validation: resolve(import.meta.dirname, "src/validation/index.ts"),
      },
      formats: ["es"],
      fileName: (format, entryname) => {
        if (format === "es") {
          return `${entryname}.js`;
        }
        return `${entryname}.${format}.js`;
      },
    },
    rollupOptions: {
      output: {
        // Stable shared-chunk names so scripts/bundle-budgets.json can key them.
        chunkFileNames: "[name]-chunk.js",
      },
      onwarn(warning, warn) {
        if (warning.code === "EVAL") throw new Error(warning.message);
        warn(warning);
      },
      external: [
        "fs",
        "path",
        "url",
        "chalk",
        "semver",
        "yargs",
        "yargs/helpers",
      ],
    },
    target: "node16",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
  },
  plugins: [
    dts({
      insertTypesEntry: true,
      outDir: "dist",
    }),
  ],
});

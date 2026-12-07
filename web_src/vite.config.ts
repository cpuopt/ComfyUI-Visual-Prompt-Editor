import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    outDir: path.resolve(__dirname, "../web/dist"),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, "src/main.ts"),
      name: "ComfyUIVisualPromptEditor",
      formats: ["es"],
      fileName: () => "visual_prompt_editor.js",
    },
    rollupOptions: {
      external: (id) => id.endsWith("/scripts/app.js") || id === "../../scripts/app.js",
      output: {
        inlineDynamicImports: true,
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith(".css")) {
            return "visual_prompt_editor.css";
          }
          return "[name][extname]";
        },
      },
    },
  },
});

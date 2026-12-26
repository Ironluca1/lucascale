import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
	root: fileURLToPath(new URL(".", import.meta.url)),
	base: "/business/",
	plugins: [react()],
	build: {
		outDir: fileURLToPath(new URL("../public/business", import.meta.url)),
		emptyOutDir: true,
	},
});

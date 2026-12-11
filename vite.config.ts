import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  define: {
    // Build number shown to testers and stamped on logs and reports (Netlify sets COMMIT_REF).
    "import.meta.env.VITE_BUILD_ID": JSON.stringify((process.env.COMMIT_REF || "").slice(0, 7)),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));

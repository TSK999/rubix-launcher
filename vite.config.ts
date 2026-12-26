import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  base: "./",
  define: { "import.meta.env.VITE_APP_VERSION": JSON.stringify(process.env.npm_package_version || "development") },
  build: { target: "es2022" },
  server: {
    host: process.env.RUBIX_DEV_HOST || "127.0.0.1",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), { name: "production-policy", apply: "build", transformIndexHtml: (html:string) => html.replace("<head>", "<head>\n    <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https: http:; font-src 'self' data: https:; connect-src 'self' https: wss: blob: data:; media-src 'self' https: blob: data:; frame-src https:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'\">") }, mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));

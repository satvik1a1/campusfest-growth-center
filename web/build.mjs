// Bundles the app into dist/ with esbuild. `node build.mjs`
import * as esbuild from "esbuild";
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/assets", { recursive: true });
await esbuild.build({
  entryPoints: ["src/main.jsx"], bundle: true, minify: true, sourcemap: false, format: "esm", target: ["es2020"],
  outfile: "dist/assets/app.js", jsx: "automatic", loader: { ".js": "jsx" },
  define: { "process.env.NODE_ENV": '"production"' }, logLevel: "warning",
});
cpSync("index.html", "dist/index.html");
writeFileSync("dist/vercel.json", readFileSync("vercel.json"));
console.log("built dist/");

import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  // ESM and CommonJS, each with its own declarations.
  format: ["esm", "cjs"],
  platform: "node",
  target: "node22",
  dts: true,
  // Writes main/module/types/exports in package.json from the build.
  exports: true,
  // Fails the build on packaging mistakes and wrong type resolution.
  publint: true,
  attw: { profile: "node16", level: "error" },
});

// @ts-check
import eslint from "@eslint/js";
import n from "eslint-plugin-n";
import eslintPluginPrettierRecommended from "eslint-plugin-prettier/recommended";
import sonarjs from "eslint-plugin-sonarjs";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["eslint.config.mjs", "dist/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  // SonarJS (bugs and code smells) for the library and its tests.
  {
    ...sonarjs.configs.recommended,
    files: ["src/**/*.ts", "test/**/*.ts"],
  },
  {
    files: ["src/**/*.ts", "test/**/*.ts"],
    rules: {
      // Covered by @typescript-eslint/no-unused-vars (with the `_` convention).
      "sonarjs/no-unused-vars": "off",
    },
  },
  {
    // Tests target containers on Docker networks: plain-HTTP URLs and
    // container IP addresses.
    files: ["test/**/*.ts"],
    rules: {
      "sonarjs/no-clear-text-protocols": "off",
      "sonarjs/no-hardcoded-ip": "off",
    },
  },
  // eslint-plugin-n (Node.js): APIs and syntax missing from the oldest Node in
  // `engines`, imports of missing or unlisted packages, src/ importing
  // devDependencies (src/ is checked as the published dist/), process.exit().
  {
    ...n.configs["flat/recommended"],
    files: ["src/**/*.ts", "test/**/*.ts"],
    settings: {
      n: {
        tryExtensions: [".ts", ".js", ".json"],
        convertPath: { "src/**/*.ts": ["^src/(.+)\\.ts$", "dist/$1.mjs"] },
      },
    },
  },
  {
    // tsc resolves TypeScript imports (bundler resolution: extensionless and
    // directory imports, which the plugin's ESM resolver rejects).
    files: ["**/*.ts"],
    rules: { "n/no-missing-import": "off" },
  },
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
      sourceType: "module",
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-floating-promises": [
        "warn",
        {
          // node:test's describe/it return promises the runner tracks.
          allowForKnownSafeCalls: [
            {
              from: "package",
              package: "node:test",
              name: ["describe", "it", "test", "suite"],
            },
          ],
        },
      ],
      "@typescript-eslint/no-unsafe-argument": "warn",
      "prettier/prettier": "error",
    },
  },
);

// Lint for the Example App. Same rule set as the newest source app: TypeScript type-checked rules, React hooks,
// no secrets (with a Dynatrace token pattern), no unsanitized DOM writes, and Strato imports from sub-packages only.
import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import noSecrets from "eslint-plugin-no-secrets";
import react from "eslint-plugin-react";
import security from "eslint-plugin-security";
import n from "eslint-plugin-n";
import nounsanitized from "eslint-plugin-no-unsanitized";
import pluginMicrosoftSdl from "@microsoft/eslint-plugin-sdl";

const stratoSubpackagesOnly = [
  "error",
  {
    paths: [
      { name: "@dynatrace/strato-components", message: "Import from a sub package, e.g. '@dynatrace/strato-components/buttons'." },
      { name: "@dynatrace/strato-design-tokens", message: "Import from a sub package, e.g. '@dynatrace/strato-design-tokens/colors'." },
    ],
  },
];

export default defineConfig([
  globalIgnores([
    "**/node_modules",
    "**/dist",
    "**/.dt-app",
    "**/coverage",
    "qa/**",
    "qa-shots/**",
    "**/app.config.*",
    "vitest.config.mts",
    "eslint.config.mjs",
  ]),
  { settings: { react: { version: "18" } } },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true } },
    plugins: {
      eslint,
      "@typescript-eslint": tseslint.plugin,
      react,
      "react-hooks": reactHooks,
      noSecrets,
      security,
      n,
      nounsanitized,
      "@microsoft/sdl": pluginMicrosoftSdl,
    },
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.recommendedTypeChecked,
      react.configs.flat.recommended,
      nounsanitized.configs.recommended,
    ],
    rules: {
      "no-eval": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-deprecated": "error",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react/no-unescaped-entities": "off",
      "react/prop-types": "off",
      "react/no-danger": "error",
      "react/jsx-no-script-url": "error",
      "nounsanitized/method": "error",
      "nounsanitized/property": "error",
      "@microsoft/sdl/no-inner-html": "error",
      "@microsoft/sdl/no-document-write": "error",
      "noSecrets/no-secrets": [
        "error",
        { additionalRegexes: { "Dynatrace Token": "dt0[a-zA-Z]{1}[0-9]{2}\\.[A-Z0-9]{8,24}\\.[A-Z0-9]{64}" } },
      ],
      "no-restricted-imports": stratoSubpackagesOnly,
    },
  },
  {
    // Tests may use mocked query results; relax only the unsafe-any rules that mocks need.
    files: ["**/__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/unbound-method": "off",
    },
  },
]);

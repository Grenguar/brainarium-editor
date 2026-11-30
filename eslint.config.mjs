import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      ".pnpm-store/**",
      ".webpack/**",
      "out/**",
      "dist/**",
      "node_modules/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The vault core and shared contracts run in the self-hosted web server
    // too (ADR-007), so they must never reach for Electron.
    files: [
      "src/core/**",
      "src/server/**",
      "src/shared/**",
      "src/main/indexer/**",
      "src/main/security/**",
      "src/main/vault/**",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              message: "Keep host-independent code free of Electron.",
              name: "electron",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["*.js"],
    languageOptions: {
      globals: {
        __dirname: "readonly",
        module: "readonly",
        require: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
);

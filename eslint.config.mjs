import js from "@eslint/js";
import tseslint from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import eslintConfigPrettier from "eslint-config-prettier";
import globals from "globals";

// ESLint Flat Config for mixed JS/TS ESM backend
// - Keeps rules light to ease adoption (no type-aware rules yet)
// - Disable formatting-related rules via eslint-config-prettier (use Prettier for formatting)
export default [
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      "logs/**",
      "scripts/node_modules/**",
      ".wwebjs_auth/**",
      ".wwebjs_cache/**",
      "uploads/**",
      "temp/**",
    ],
  },
  js.configs.recommended,
  {
    // Base Node globals for all files
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      // So initial adoption doesn't fail CI; we can tighten later
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "no-empty": "warn",
      "no-useless-catch": "warn",
      "no-undef": "warn",
      "no-control-regex": "warn",
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: "module",
    },
    plugins: { "@typescript-eslint": tseslint },
    rules: {
      ...tseslint.configs.recommended.rules,
      // Common safety/convenience tweaks
      "no-console": ["warn", { allow: ["warn", "error", "info"] }],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/ban-ts-comment": "warn",
    },
  },
  {
    files: ["tests/**/*.{js,mjs}"],
    languageOptions: {
      globals: { ...globals.jest, ...globals.node },
    },
    rules: {
      "no-undef": "off",
      "no-console": "off",
      "no-unused-vars": "off",
    },
  },
  {
    files: ["tests/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.jest, ...globals.node },
    },
    plugins: { "@typescript-eslint": tseslint },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-var-requires": "off",
      "no-console": "off",
      "@typescript-eslint/no-unused-vars": ["off", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/ban-ts-comment": "warn",
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    files: ["scripts/**/*.{js,mjs}"],
    languageOptions: {
      globals: {
        ...globals.node,
        fetch: "readonly",
        setTimeout: "readonly",
        __dirname: "readonly",
      },
    },
    rules: {
      "no-console": "off",
      "no-undef": "off",
      "no-empty": "off",
      "no-unused-vars": "off",
    },
  },
  // Turn off stylistic rules that conflict with Prettier
  eslintConfigPrettier,
];

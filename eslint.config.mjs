import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const eslintConfig = [...nextCoreWebVitals, ...nextTypescript, {
  rules: {
    // TypeScript rules
    "@typescript-eslint/no-explicit-any": "off",
    "@typescript-eslint/no-unused-vars": "off",
    "@typescript-eslint/no-non-null-assertion": "off",
    "@typescript-eslint/ban-ts-comment": "off",
    "@typescript-eslint/prefer-as-const": "off",
    "@typescript-eslint/no-unused-disable-directive": "off",
    
    // React rules
    "react-hooks/exhaustive-deps": "off",
    "react-hooks/purity": "off",
    "react/no-unescaped-entities": "off",
    "react/display-name": "off",
    "react/prop-types": "off",
    "react-compiler/react-compiler": "off",
    
    // Next.js rules
    "@next/next/no-img-element": "off",
    "@next/next/no-html-link-for-pages": "off",
    
    // General JavaScript rules
    "prefer-const": "off",
    "no-unused-vars": "off",
    "no-console": "off",
    "no-debugger": "off",
    "no-empty": "off",
    "no-irregular-whitespace": "off",
    "no-case-declarations": "off",
    "no-fallthrough": "off",
    "no-mixed-spaces-and-tabs": "off",
    "no-redeclare": "off",
    "no-undef": "off",
    "no-unreachable": "off",
    "no-useless-escape": "off",
  },
}, {
  // Los scripts de build/CI (CommonJS) usan require() por diseño —
  // se desactiva la regla solo para esos archivos
  files: [
    "**/*.cjs",
    "scripts/**/*.js",
    "scripts/**/*.mjs",
  ],
  rules: {
    "@typescript-eslint/no-require-imports": "off",
  },
}, {
  // public/sw.js, workbox-*.js y swe-worker-*.js son artefactos generados
  // por next-pwa en el build (están en .gitignore, no existen en CI) —
  // se excluyen del lint para que el resultado local == CI
  ignores: [
    "node_modules/**",
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "examples/**",
    "skills",
    "public/sw.js",
    "public/sw.js.map",
    "public/workbox-*.js",
    "public/workbox-*.js.map",
    "public/swe-worker-*.js",
    "public/fallback-*.js",
    "public/fallback-*.js.map",
    "public/swe-worker-*.js.map",
    "src/generated/**",
    // v4.2.0: artefactos del build Android local (web assets copiados a
    // android/app/build tras `cap sync`) — en CI no existen; ignorarlos
    // mantiene el lint local == CI
    "android/app/build/**",
    "android/build/**",
    "android/capacitor-cordova-android-plugins/build/**",
    "android/app/src/main/assets/public/**",
    ".mobile-build-excluded/**",
  ]
}];

export default eslintConfig;

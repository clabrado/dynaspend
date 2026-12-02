import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    css: false,
    include: ["ui/**/*.test.{ts,tsx}"],
    server: { deps: { inline: [/@dynatrace\/strato/] } },
  },
});

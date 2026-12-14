import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#f3efe6",
        ink: "#1c1915",
        moss: "#1f6f5b",
        mossDeep: "#143f34",
        copper: "#b5522a",
        line: "#e4dccf",
        card: "#fffdf9",
        muted: "#6f675e",
        sand: "#f7f4ee",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "ui-serif", "Georgia", "serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(28, 25, 21, 0.04), 0 12px 32px rgba(28, 25, 21, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;

const { themeColors } = require("./theme.config");
const plugin = require("tailwindcss/plugin");

const SCALE_ROLES = ["background", "foreground", "primary", "accent", "secondary"];
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

function buildScale(role) {
  const scale = {};
  for (const step of STEPS) {
    scale[step] = `var(--color-${role}-${step})`;
  }
  const flat = themeColors[role];
  scale.DEFAULT = flat ? `var(--color-${role})` : `var(--color-${role}-50)`;
  return scale;
}

const tailwindColors = {};
for (const [name, swatch] of Object.entries(themeColors)) {
  if (SCALE_ROLES.some((r) => name.startsWith(`${r}-`))) continue;
  if (SCALE_ROLES.includes(name)) {
    tailwindColors[name] = buildScale(name);
    tailwindColors[name].light = swatch.light;
    tailwindColors[name].dark = swatch.dark;
  } else {
    tailwindColors[name] = {
      DEFAULT: `var(--color-${name})`,
      light: swatch.light,
      dark: swatch.dark,
    };
  }
}

module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{js,ts,tsx}", "./components/**/*.{js,ts,tsx}", "./lib/**/*.{js,ts,tsx}", "./hooks/**/*.{js,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: tailwindColors,
    },
  },
  plugins: [
    plugin(({ addVariant }) => {
      addVariant("light", ':root:not([data-theme="dark"]) &');
      addVariant("dark", ':root[data-theme="dark"] &');
    }),
  ],
};
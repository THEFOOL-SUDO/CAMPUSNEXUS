/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        campus: {
          bg: "#F8FAF8",
          surface: "#FFFFFF",
          sidebar: "#0F5132",
          sidebarDeep: "#0B3D25",
          primary: "#0F5132",
          emerald: "#16865B",
          lime: "#C8F169",
          limeSoft: "#E6FAAC",
          primarySoft: "#E9F5EF",
          blue: "#2563EB",
          amber: "#C9821E",
          red: "#C93B3B",
          border: "#DCE4DE",
          ink: "#17211C",
          muted: "#586962",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(23, 33, 28, 0.04), 0 4px 16px rgba(15, 81, 50, 0.04)",
        elevated: "0 12px 32px rgba(23, 33, 28, 0.09), 0 2px 6px rgba(15, 81, 50, 0.05)",
      },
    },
  },
  plugins: [],
};

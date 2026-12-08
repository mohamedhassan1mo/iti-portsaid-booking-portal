/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#961d2c", // blue
        secondary: "#777e88", // gray
        accent: "#f59e0b", // amber
        danger: "#ef4444", // red
        success: "#22c55e", // green
        background: "#f3f4f6", // light gray
      },
    },
  },
  plugins: [],
};

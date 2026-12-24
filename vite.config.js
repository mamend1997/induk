import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/lucide-react/")) return "icons";
          if (id.includes("/node_modules/chart.js/") || id.includes("/node_modules/react-chartjs-2/") || id.includes("/node_modules/chartjs-plugin-datalabels/")) return "charts";
          if (id.includes("/node_modules/react/") || id.includes("/node_modules/scheduler/")) return "react";
          if (id.includes("/node_modules/@firebase/auth/") || id.includes("/node_modules/firebase/auth/")) return "firebase-auth";
          if (id.includes("/node_modules/@firebase/firestore/") || id.includes("/node_modules/firebase/firestore/")) return "firebase-firestore";
          if (id.includes("/node_modules/@firebase/storage/") || id.includes("/node_modules/firebase/storage/")) return "firebase-storage";
          if (id.includes("/node_modules/@firebase/") || id.includes("/node_modules/firebase/")) return "firebase-core";
          return undefined;
        },
      },
    },
  },
});

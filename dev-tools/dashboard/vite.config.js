import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nxDashboardApi } from "./devserver/plugin.js";

export default defineConfig({
  plugins: [react(), nxDashboardApi],
  server: {
    // 5173 = jsx-Dashboard. 5174 hatten wir geplant, ist bei dir aber von
    // einem anderen Node-Prozess belegt -- 5180 ist frei.
    port: 5180,
    strictPort: true,
  },
});

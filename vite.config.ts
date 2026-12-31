import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import eruda from "vite-plugin-eruda";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    forwardConsole: true,
  },
  preview: {
    host: "0.0.0.0",
  },
  plugins: [
    vinext(),
    eruda(),
    cloudflare({
      remoteBindings: process.env.SYNC_REMOTE_BINDINGS === "true",
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});

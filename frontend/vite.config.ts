import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const api = process.env.API_URL ?? 'http://localhost:5080'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true, // reachable from phones on the same Wi-Fi
    port: 5173,
    proxy: {
      // xfwd passes the original host (e.g. your Wi-Fi IP) so QR codes point somewhere phones can open
      '/api': { target: api, xfwd: true },
      '/uploads': api,
      '/hubs': { target: api, ws: true },
    },
  },
  build: {
    outDir: '../backend/RestroQR.Api/wwwroot',
    emptyOutDir: false, // keep wwwroot/uploads
  },
})

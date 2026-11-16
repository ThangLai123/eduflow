import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteExamApiPlugin } from './src/server/viteApiPlugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), viteExamApiPlugin()],
  // 5173 hiện đang có frontend khác, 5174 dành cho EduFlow Bank Admin.
  server: { port: 5175, strictPort: true },
})

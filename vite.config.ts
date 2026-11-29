import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteExamApiPlugin } from './src/server/viteApiPlugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), viteExamApiPlugin()],
  // 5173 hiện đang có frontend khác, 5174 dành cho EduFlow Bank Admin.
  server: { port: 5175, strictPort: true },
  build: {
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) {
            return 'vendor-react';
          }
          if (id.includes('@supabase')) {
            return 'vendor-supabase';
          }
          if (id.includes('recharts') || id.includes('d3-')) {
            return 'vendor-charts';
          }
          if (id.includes('exceljs')) {
            return 'vendor-excel';
          }
          if (id.includes('/docx/') || id.includes('\\docx\\')) {
            return 'vendor-docx';
          }
          if (id.includes('pdf-lib') || id.includes('@pdf-lib')) {
            return 'vendor-pdf-export';
          }
          if (id.includes('pdfjs-dist')) {
            return 'vendor-pdf-reader';
          }
          if (id.includes('tesseract.js')) {
            return 'vendor-ocr';
          }
          if (id.includes('lucide-react')) {
            return 'vendor-icons';
          }
          return undefined;
        },
      },
    },
  },
})

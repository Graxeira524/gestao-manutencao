import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    // uma única cópia de React e do roteador: duas cópias quebram os contextos
    // ("useLocation() may be used only in the context of a <Router>")
    dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'],
  },
  // Pré-processa tudo na partida: evita que uma dependência carregada sob demanda
  // (recharts no painel do engenheiro) force uma nova otimização e duplique o React.
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-dom/client', 'react-router-dom', '@supabase/supabase-js', 'lucide-react', 'recharts', 'zod', 'jspdf', 'jspdf-autotable'],
  },
})

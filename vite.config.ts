import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  /**
   * 后端代理：前端统一用同域（window.location.origin）访问 PocketBase。
   * - dev     ：Vite dev server 代理到本地 PocketBase
   * - preview ：预览生产构建，行为与生产（容器内 nginx）一致
   * - 生产    ：容器内 nginx 反代 /api、/_/ 到 PocketBase
   */
  const proxy = {
    '/api': {
      target: env.POCKETBASE_URL || 'http://127.0.0.1:8090',
      changeOrigin: true,
      // realtime 订阅是 SSE，长连接不要被代理掐断
      timeout: 0,
      proxyTimeout: 0,
    },
  }

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: { proxy },
    preview: { proxy },
  }
})

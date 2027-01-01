import path from "path"
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"

/**
 * 构建版本号（显示在「我的」页底部）：
 * 1. 优先用构建环境传入的 VITE_APP_VERSION（Docker 构建时由 tag / APP_VERSION arg 注入）
 * 2. 本地开发用 git 最近的 tag（如 v1.2.1）
 * 3. 都没有时回退 package.json 的 version
 */
function resolveAppVersion() {
  const fromEnv = (process.env.VITE_APP_VERSION || "").trim()
  if (fromEnv) return fromEnv.replace(/^v/i, "")
  try {
    const tag = execSync("git describe --tags --abbrev=0", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim()
    if (tag) return tag.replace(/^v/i, "")
  } catch {
    /* 没有 git 环境就回退 package.json */
  }
  try {
    const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
      version?: string
    }
    return pkg.version || "dev"
  } catch {
    return "dev"
  }
}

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
    define: {
      __APP_VERSION__: JSON.stringify(resolveAppVersion()),
    },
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

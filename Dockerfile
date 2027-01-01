# ============================================================
# 织间 zhijian —— 单容器镜像（前端静态 + PocketBase + 反向代理）
#
# 构建：docker build -t zhijian:1.0 .
# 运行：docker run -d --name zhijian -p 8099:80 -v ./data/pb_data:/pb/pb_data zhijian:1.0
#
# 依赖的基础镜像只有两个（node:20-alpine、nginx:stable-alpine）。
# ============================================================

# ---------- 1. 构建前端 + 准备 PocketBase 二进制 ----------
FROM node:20-alpine AS build
WORKDIR /app

# npm 源可换（国内可指向淘宝源：https://registry.npmmirror.com）
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm config set registry ${NPM_REGISTRY}

# 先装依赖，利用镜像层缓存
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# 留空 = 前端用同域地址（推荐，无需知道最终域名）
# 只有需要跨域调用 PocketBase 时才填，例如 https://pb.example.com
ARG VITE_POCKETBASE_URL=""
# 页面显示的版本号；构建时由 GitHub Actions 传入 tag（如 v1.2.2）
ARG APP_VERSION=dev
ENV VITE_APP_VERSION=$APP_VERSION
ENV VITE_POCKETBASE_URL=$VITE_POCKETBASE_URL

RUN npm run build

# ---- 下载 PocketBase 可执行文件 ----
ARG PB_VERSION=0.40.6
ARG TARGETARCH

RUN set -eux; \
    mkdir -p /pb; \
    apk add --no-cache curl unzip; \
    case "$TARGETARCH" in \
      amd64)  PB_ARCH=amd64  ;; \
      arm64)  PB_ARCH=arm64  ;; \
      armv7)  PB_ARCH=armv7  ;; \
      *) echo "不支持的架构: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /tmp/pb.zip \
      "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${PB_ARCH}.zip"; \
    unzip -q /tmp/pb.zip -d /pb; \
    chmod +x /pb/pocketbase; \
    /pb/pocketbase --version


# ---------- 2. 运行时 ----------
FROM nginx:stable-alpine

ARG PB_VERSION=0.40.6
ARG APP_VERSION=dev
LABEL org.opencontainers.image.title="zhijian" \
      org.opencontainers.image.description="织间 · 情侣生活记录（Vite SPA + PocketBase）" \
      org.opencontainers.image.version="${APP_VERSION}"

# tzdata：让容器内时间是东八区；python3：运行可选运维脚本（warm_thumbs.py）
RUN apk add --no-cache tzdata python3
ENV TZ=Asia/Shanghai

# PocketBase 可执行文件 + 钩子（业务逻辑：状态机 / 积分 / 配对 / 菜谱统计）
COPY --from=build /pb/pocketbase /usr/local/bin/pocketbase
COPY pb_hooks /pb/pb_hooks

# 可选运维脚本（预热缩略图等）
COPY scripts /app/scripts

# 集合迁移定义（启动时 auto_migrate 读取 /app/migrations 自动建集合/补字段）
COPY src/modules/*/migrations /app/migrations

# 前端静态文件
COPY --from=build /app/dist /usr/share/nginx/html

# nginx 配置：静态站点 + 反代 /api 与 /_/ 到 PocketBase
COPY nginx.conf /etc/nginx/conf.d/default.conf

RUN mkdir -p /pb/pb_data

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1/api/health || exit 1

# PocketBase 只监听容器内部（127.0.0.1），对外仅暴露 nginx 的 80 端口
CMD ["/bin/sh", "-c", "/usr/local/bin/pocketbase serve --http=127.0.0.1:8090 --dir=/pb/pb_data --hooksDir=/pb/pb_hooks & exec nginx -g 'daemon off;'"]

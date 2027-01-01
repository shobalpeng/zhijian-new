# 织间 zhijian —— NAS（Docker）部署指南

一个容器同时跑 **前端静态站点 + PocketBase**，对外只暴露一个端口，NAS 上最省事。

```
                    ┌──────────────── 容器 zhijian ────────────────┐
 浏览器 ──:8099 ──▶ │ nginx :80                                   │
                    │   /          → 前端静态文件（SPA）          │
                    │   /api/      → PocketBase :8090（仅内部）   │
                    │   /_/        → PocketBase 管理后台          │
                    └──────────────┬─────────────────────────────┘
                                   │
                          /pb/pb_data（挂载到宿主机）
                          数据库 + 上传的图片
```

---

## 一、前置条件

| 项目 | 要求 |
|---|---|
| NAS | 支持 Docker（群晖 Container Manager / 威联通 Container Station / fnOS / Unraid 等） |
| 架构 | amd64 或 arm64 均可（GHCR 镜像同时包含两种架构） |
| 端口 | 选一个空闲端口，例如 `8099`（不要用 80，NAS 自己的反代通常占了） |
| 网络 | 基础功能运行期不需要外网；使用旅行/照片足迹时，容器要能访问 MT Photos（建议填 NAS 局域网 IP，不要填 `127.0.0.1`），浏览器要能访问腾讯地图 JS 脚本域名 |

**默认流程**：GitHub Actions 构建镜像 → NAS `docker pull` + `docker compose up -d`。完整步骤见 [`deploy/GITHUB-ACTIONS.md`](./GITHUB-ACTIONS.md)。

---

## 二、拉取镜像并启动

`docker-compose.yml` 默认使用 GHCR 的 `:latest`，支持用环境变量 `ZJ_IMAGE` 指定版本。

```bash
# 1) 登录 GHCR（私有包需要；PAT 权限勾 read:packages）
docker login ghcr.io -u <GitHub用户名> -p <PAT>

# 2) 拉取版本镜像
cd /volume1/docker/zhijian
docker pull ghcr.io/<用户名>/zhijian:v1.2.2

# 3) 固定本次版本（写入同目录 .env，或临时环境变量）
echo 'ZJ_IMAGE=ghcr.io/<用户名>/zhijian:v1.2.2' > .env

# 4) 启动
docker compose up -d
docker compose ps
docker compose logs -f zhijian
```

浏览器打开 `http://<NAS内网IP>:8099`。

> 升级版本时：`docker pull` 新版本 → 更新 `.env` 里的 `ZJ_IMAGE` → `docker compose up -d`。数据在 `data/pb_data` 卷里不会丢。

---

## 三、准备数据

数据全在 `pb_data` 这一个目录里（数据库 + 上传的图片），**备份/迁移都只备份它**。旅行模块的足迹/年份/每日记录/花费/行程也在数据库里；**MT Photos 缩略图不落库**（访问时由后端实时代理），自定义封面只保存 md5。

### 迁移现有数据

在**开发机**上先把 PocketBase 停掉（否则 SQLite 的 WAL 文件可能不一致），再整个目录拷走：

```powershell
# Windows（开发机）：先停 PocketBase
Stop-Process -Name pocketbase -Force -ErrorAction SilentlyContinue

# 打包 .pocketbase/pb_data（含 data.db / storage / wal），路径按实际项目目录替换
Compress-Archive -Path "<项目目录>\.pocketbase\pb_data\*" `
                  -DestinationPath "<项目目录>\pb_data.zip" -Force
```

把 `pb_data.zip` 上传到 NAS，解压到项目目录下的 `data/pb_data`（得到 `data/pb_data/data.db`、`storage/` 等）。迁移前建议先备份一份现有 `data/pb_data`。

### 全新空库

什么都不用准备，直接准备空目录 `data/pb_data` 启动，见下一节。

---

## 四、新建部署（无旧数据）

1. 准备空的数据目录 `data/pb_data`，启动容器。启动钩子 `auto_migrate` 会自动创建全部集合、字段、索引与访问规则（含 `users` 的 `username` / `invite_code` / `paired_user` / `is_admin` 扩展字段），**不需要手动建表**；日志里会看到 `[auto_migrate] 新建集合 …` / `更新集合 users …`。

2. 创建首个超级管理员（PocketBase v0.40 **没有默认管理员账号密码**，`PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD` 环境变量也不生效）。二选一：
   - 浏览器打开 `http://<NAS内网IP>:8099/_/`，按页面引导创建；
   - 或在容器内执行：
     ```bash
     docker compose exec zhijian /usr/local/bin/pocketbase superuser upsert \
       admin@zhijian.app '换成你自己的强密码' --dir=/pb/pb_data
     ```

3. 用该账号登录 `/_/` 后台；普通用户在首页注册，再用邀请码「绑定伴侣」。

4. 需要用企业微信推送 / 纪念日提醒时：在「我的 → 消息推送」填写企业配置（企业ID、Secret、AgentId、素材 ID，两人共用），每个账号再各自设置自己的「接收人」（按账号独立，只有自己能看到）。

5. 需要用旅行 / 照片足迹时：在「我的 → 照片足迹」填写 MT Photos 地址、API Key、图库 ID、常驻城市、照片阈值 N、腾讯地图 Key（JavaScript API GL）。保存后先点「测试连接」，再点「立即同步足迹」。注意：容器内的 `127.0.0.1` 指向容器自己，MT Photos 在宿主机/局域网时请填 NAS 的局域网 IP；腾讯地图 Key 的域名白名单要包含访问织间的域名或 IP。

---

## 五、验证

浏览器打开 `http://<NAS内网IP>:8099`

| 检查 | 期望 |
|---|---|
| 首页 | 正常渲染，显示「织间」 |
| 登录 | 全新部署：先注册账号再配对；迁移旧数据时：用原有账号登录 |
| 管理后台 | `http://<NAS内网IP>:8099/_/` 能打开并登录 |
| 图片 | 聚餐列表里的照片能显示（说明 `storage/` 挂载正确） |
| 实时同步 | 在后台改一条记录，前端页面会自动刷新（SSE 反代正常） |
| 微信提醒 | 「我的 → 消息推送」里企业配置保存后，各自设置接收人，点「发送测试」能收到企业微信消息 |
| 旅行足迹 | 「我的 → 照片足迹」测试连接成功并同步后，旅游页能看到地点、地图与时间线；地点详情能加载缩略图。未配置 MT Photos 时也能新建行程并手动添加城市 / 足迹 |

---

## 六、域名 + HTTPS（推荐）

在 NAS 的反向代理里新增一条规则（群晖：控制面板 → 登录门户 → 高级 → 反向代理）：

| 项 | 值 |
|---|---|
| 源站协议 | HTTP |
| 源站主机名 / 端口 | `127.0.0.1` / `8099` |
| 目标协议 | HTTPS |
| 目标主机名 | 你的域名 |
| 目标端口 | `443` |
| 证书 | Let's Encrypt（群晖可自动申请） |

> 如果你的反代是 **nginx** 而不是 NAS 自带的，需要加这几项，否则实时订阅和图片上传会出问题：
> ```nginx
> proxy_buffering off;         # realtime(SSE) 必需
> client_max_body_size 40m;    # 图片上传
> proxy_read_timeout 3600s;
> ```

**建议用 HTTPS**：公网访问时避免密码和 token 明文传输。注意登录态由前端 SDK 保存在浏览器 localStorage（Authorization 头），HTTP 下也能登录，并非“必须 HTTPS 才能保持登录”。

---

## 七、日常运维

### 备份

```bash
# 1. 停服（保证 SQLite 一致）
docker compose stop

# 2. 打包数据目录
cd /volume1/docker/zhijian
tar czf ~/zhijian-backup-$(date +%Y%m%d).tar.gz data/pb_data

# 3. 启动
docker compose start
```

也可以直接备份整个 `data/pb_data` 目录（NAS 的快照/定时任务更省事）。

### 升级

```bash
docker pull ghcr.io/shobalpeng/zhijian:v1.2.2   # 换成目标版本（仓库所有者按实际替换）
echo 'ZJ_IMAGE=ghcr.io/shobalpeng/zhijian:v1.2.2' > .env
docker compose up -d
```

数据在挂载卷里，升级镜像不会丢数据。新增集合 / 字段 / 索引 / 规则会在容器启动时由 `auto_migrate` 自动补齐（看日志 `[auto_migrate]` 行）。

### 回滚

```bash
docker compose down
# 恢复备份到 data/pb_data
docker compose up -d
```

### 常用命令

```bash
docker compose logs -f zhijian        # 看日志（含 PocketBase 钩子报错）
docker compose exec zhijian pocketbase --help
docker compose exec zhijian ls -la /pb/pb_data
```

---

## 八、常见问题

| 现象 | 原因 / 解决 |
|---|---|
| **全新部署登录不了 `/_/`，不知道管理员密码** | 没有默认账号密码：打开 `/_/` 首次引导创建，或执行 `docker compose exec zhijian /usr/local/bin/pocketbase superuser upsert <邮箱> <密码> --dir=/pb/pb_data` |
| **纪念日/生日提醒没收到** | ① 记录要开启「微信提醒」并设置了提前天数/提醒时间；② 企业配置和当前账号自己的「我的接收人」都要填；③ 只在提前窗口内（距下次 ≤ 提前天数，含当天）的北京时间设定分钟发送；④ 容器要在运行；确认日志里有 `[anniversary_reminder]` |
| **旅行缩略图加载失败 / 502** | 检查容器能否访问 MT Photos 地址（不要填 `127.0.0.1` 或 `localhost`，它们指向容器自身；请用 NAS 局域网 IP 或可达域名），以及 API Key 是否有效；缩略图是后端向 MT Photos 按 md5 实时代理，不落库 |
| **旅行地图空白 / 加载失败** | 检查腾讯地图 Key 是否为 JavaScript API GL、域名白名单是否包含当前访问地址、浏览器能否访问 `map.qq.com`；世界地图/中国地图数据在 `public/geo/` |
| **旅行同步失败或测试连接失败** | 先确认 MT Photos 在运行且 API Key 有读权限；同步地点时会逐个读取 MT 的时间线接口，地点多时耗时数秒属正常，页面会显示同步进度 |
| **升级后怎么确认自动迁移生效** | 看启动日志是否有 `[auto_migrate] 新建集合/更新集合 …`；没有则说明迁移 JSON 指纹没变、无需改动；有 `应用失败` 会打印集合名，不会写 stamp，下次启动重试 |
| **`invalid containerPort: 80`** | compose 的 `ports` 写法被 NAS 的解析器误读。已把 `docker-compose.yml` 改成**长语法 + 纯数字**（`target: 80` / `published: 8099`）。若仍报错，直接用最简版本：<br>`ports:`<br>`  - "8099:80"`<br>（注意**必须带引号**：YAML 1.1 会把没引号的 `8099:80` 当成 60 进制数 `485980`） |
| 页面能开但数据全是空的 | `data/pb_data` 没挂对，或 `pb_data` 是从运行中的实例直接拷的（SQLite 不一致）→ 停服后重拷 |
| 图片显示 404 | `storage/` 没随 `pb_data` 一起拷过去 |
| 登录后立刻掉线 | 先确认接口 401/网络反代正常；登录态在浏览器 localStorage，不依赖 Cookie；公网建议 HTTPS，但 HTTP 下也能登录 |
| 实时同步不刷新 | 反代开了缓冲 → `proxy_buffering off` |
| 任务/心愿的积分不对 | `pb_hooks/` 没进镜像 → 确认目录在，且容器内 `ls /pb/pb_hooks` 有 `.pb.js` 文件 |
| 改了密码后界面显示「未绑定」 | 旧版前端 bug（改密码会作废 token），已在新版修复：改密后自动重新登录 |
| 宿主机 8099 端口被占用 | 改 `docker-compose.yml` 里 `ports` 的 `published`（宿主机端口）；容器内 PocketBase 的 8090 不对外暴露，不存在端口冲突 |

---

## 九、与其他方案的取舍

| 方案 | 适用 | 缺点 |
|---|---|---|
| **单容器（本方案）** | 绝大多数 NAS | 无法单独扩缩 PocketBase |
| PocketBase 单独容器 + NAS 托管静态站 | 已有成熟静态站流程 | 配置分散，跨域要处理 |
| PocketBase 官方镜像 + 独立前端镜像 | 需要 K8s / 多环境 | 对家用 NAS 过重 |

> ⚠️ 注意：PocketBase 官方 `ghcr.io/muktihari/pocketbase` 镜像**不包含**本项目的业务钩子，用它必须把 `pb_hooks/` 挂进去，否则状态机与积分逻辑不会执行。

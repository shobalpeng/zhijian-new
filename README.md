# 织间

> 两个人的生活记录本 —— 一起把日子过成值得回看的故事。

情侣 / 家庭共同使用的记录应用。分「任务」「心愿」这类需要互相确认的互动项，也分「聚餐」「菜谱」「漫游」「旅行」「纪念日 / 生日」这类一起沉淀的生活档案，中间用一套「心动积分」把两个人的参与串起来。

移动端优先，单人也能用（未配对时是个人记录模式）。

---

## ✨ 功能

| 模块 | 说明 |
| :--- | :--- |
| **任务** | 互相派活 → 提交 → 对方确认，确认后自动发放积分 |
| **心愿** | 同任务的双角色互动项，想法、约定都能记下来 |
| **聚餐** | 餐厅、菜品、花费、评分、同行人，附带统计（次数、总花费、最常去） |
| **菜谱** | 菜谱收藏 + 烹饪记录，做过几次一目了然 |
| **漫游** | 地图足迹，记录去过的地方与瞬间 |
| **旅行** | 从 MT Photos 只读同步地点足迹（可选，不配置也能手动建行程）；腾讯地图行政区填色（国内按地级市、国外按国家）；按天时间线选区间生成行程；行程详情独立页面，支持手动添加城市与足迹；账单式花费管理（多城市多选、按类别/城市/日期筛选、编辑删除与各自付款记录，不做 AA 结算）；支持自定义地点封面 |
| **纪念日** | 纪念日 / 生日两类；全局唯一置顶（首页显示已过天数）；自定义提前天数与时间的每日微信提醒 |
| **物品** | 物品与日均成本 |
| **待办** | 分为「两个人的」和「我自己的」两栏 |
| **心动积分** | 完成互动项累积积分，双方都有各自的余额 |
| **配对** | 邀请码绑定伴侣，绑定后数据互相可见 |
| **消息推送** | 企业微信自建应用；企业配置两人共用，接收人按账号独立设置 |

其他细节：

- 首页聚合待办角标、纪念日倒计时、最近动态
- 明暗主题 + 5 套配色（蓝 / 粉 / 绿 / 红 / 灰），服务端保存偏好
- 农历支持（农历纪念日 / 生日按年换算）
- 纪念日 / 生日微信提醒：进入提前窗口后每天提醒直到当天，可自定义提前天数、提醒时间与提醒对象，同一时刻多条合并成一条
- 图片上传后自动生成多档缩略图，列表页加载小图、点开看原图
- 旅行行程：行程详情是独立页面（`/travel/trips/:id`，返回 / 刷新 / 后退不丢），点标题可改名，移除 / 恢复 MT 城市，手动添加城市与足迹（不依赖 MT Photos），记一笔 / 修改花费，删除二次确认
- 旅行花费：按类别 / 城市 / 日期筛选；付款方（我 / Ta）仅作记录，不做 AA 结算；行程内花费带 `trip_id` 归属，日期重叠的行程不串账；新建 / 编辑花费走底部 Sheet（桌面端居中弹窗）
- 旅行时间线：按天选区间生成行程，已加入行程的城市显示「✓ 已入行程」徽标；选中日期后底部悬浮条显示已选范围，并与已有行程重叠提醒；底部「+」在旅游页直接新建行程
- 旅行照片足迹：MT Photos 只读同步，常驻城市自动排除，默认只展开当前年的按天时间线，支持自定义封面（从 MT 照片里选）
- 移动端优先（底部导航，桌面端居中限宽）+ iOS 风格界面：长表单 / 新建行程 / 记一笔使用底部 Sheet，删除二次确认、字段级校验、空态操作按钮、44px 触控目标、支持系统减少动态效果设置
- 「我的」页底部显示版本号（如 v1.2.2），镜像构建时自动取发布 tag 注入

### 旅行 / 照片足迹配置（可选）

1. 进入「我的 → 照片足迹」，填写 **MT Photos 地址**、**API Key**、图库 ID（默认 1）、**常驻城市**（如深圳市，不计入旅游足迹）、照片阈值 N（默认 10）、**腾讯地图 Key**（JavaScript API GL）。
2. 保存后点「测试连接」确认能读到 MT 图库，再点「立即同步足迹」。
3. 同步后会得到：地点足迹、按年统计、按天时间线、地图行政区填色；花费与行程在该模块内单独记录。
4. 没有使用 MT Photos 时，地图 / 足迹为空，但可以直接新建行程，在行程详情里手动添加城市与足迹；记一笔花费同样可用。
5. 地图 Key 的域名白名单需要包含访问织间的地址；腾讯地图脚本由浏览器加载，浏览器需能访问外网。
6. 织间只调用 MT Photos 的只读查询接口，不会修改或删除照片；API Key 只保存服务端，缩略图由后端按 md5 实时代理、不落库。

---

## 🛠 技术栈

| 领域 | 技术方案 |
| :--- | :--- |
| **后端 / 认证 / 存储** | PocketBase v0.40（Go 单文件，业务逻辑写在 `pb_hooks/*.pb.js`） |
| **前端框架** | React 19 + TypeScript |
| **构建工具** | Vite 7 |
| **UI 组件** | shadcn/ui（@base-ui/react + radix-ui） |
| **样式** | Tailwind CSS v4（CSS 变量驱动主题） |
| **路由** | React Router v7 |
| **图标** | Heroicons React |
| **其他** | date-fns、lunar-javascript（农历）、recharts、leaflet、sonner、腾讯地图 JavaScript API GL（旅行足迹地图） |
| **外部数据（可选）** | MT Photos 只读 API（旅行地点足迹来源；未配置时不影响其他模块） |

**为什么用 PocketBase**：一个可执行文件就是数据库 + 文件存储 + REST API + 认证，NAS 上一个容器就能跑起来；业务逻辑用它的 JSVM 钩子写，状态机、积分发放这类关键逻辑放在服务端，绕不开并发问题。

---

## 🚀 本地开发

### 1. 准备 PocketBase

把对应平台的 PocketBase 可执行文件放进 `.pocketbase/`：

- Windows：`.pocketbase/pocketbase.exe`
- macOS / Linux：`.pocketbase/pocketbase`

下载地址：<https://github.com/pocketbase/pocketbase/releases>（项目使用 v0.40.6）

### 2. 安装依赖

```bash
npm install
```

### 3. 启动开发环境

```bash
npm run dev
```

一条命令同时拉起 PocketBase（:8090）和 Vite（:5173），日志混在一个窗口里。

Vite 默认监听所有网卡，**手机连同一个 WiFi 也能直接调试**：

```
http://<你的局域网IP>:5173/
```

### 4. 初始化数据库

PocketBase v0.40 **没有默认管理员账号密码**，首次启动需要自己创建首个超级管理员：

- 打开 `http://127.0.0.1:8090/_/`，按页面引导创建；或
- 命令行创建：`./.pocketbase/pocketbase superuser upsert <邮箱> <密码>`

集合、字段（包括 `users` 的扩展字段 `username` / `invite_code` / `paired_user` / `is_admin`、索引与访问规则）由启动钩子 `pb_hooks/auto_migrate.pb.js` 自动创建和同步，**不需要再手动跑建表脚本**。首次启动日志里会看到 `[auto_migrate] 新建集合 …`，之后只有迁移 JSON 变化时才会再次同步。

### 5. 配对

用超级管理员在 `http://127.0.0.1:8090/_/` 里能看到全部数据。普通用户在「我的 → 绑定伴侣」用邀请码绑定后，就能共享生活记录。

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run dev` | 同时启动 PocketBase + Vite |
| `npm run build` | 类型检查 + 生产构建 |
| `npm run preview` | 预览生产构建 |
| `npm run lint` | ESLint |
| `python scripts/warm_thumbs.py <url>` | 预生成图片缩略图（需要超管密码时用 `ZJ_ADMIN_PASSWORD` 环境变量传入） |

---

## 🐳 部署（Docker）

一个容器同时提供前端静态文件与 PocketBase：

```
浏览器 ──:8099──▶ nginx :80  ┬─ /       前端（SPA）
                            ├─ /api/   → PocketBase :8090（仅容器内）
                            └─ /_/     → PocketBase 管理后台
                                   └─ data/pb_data（卷，数据库 + 上传的图片）
```

### 用 GitHub Actions 出镜像（推荐）

仓库已配置 `.github/workflows/docker-image.yml`：打 tag 即自动构建 **amd64 + arm64** 双架构镜像并推送到 `ghcr.io`。

```bash
git tag v1.2.2 && git push origin v1.2.2
```

NAS 上（`docker-compose.yml` 默认使用 GHCR 的 `:latest`，也可在同目录 `.env` 写 `ZJ_IMAGE=ghcr.io/<用户名>/zhijian:v1.2.2` 固定版本）：

```bash
docker login ghcr.io -u <GitHub用户名> -p <PAT>   # 私有包需要，PAT 需 read:packages
docker pull ghcr.io/<用户名>/zhijian:v1.2.2
ZJ_IMAGE=ghcr.io/<用户名>/zhijian:v1.2.2 docker compose up -d
```

### 完整文档

- [`deploy/README.md`](deploy/README.md) —— NAS 部署全流程：拉取 GHCR、数据迁移、首次部署、验证、运维与常见问题
- [`deploy/GITHUB-ACTIONS.md`](deploy/GITHUB-ACTIONS.md) —— 镜像构建与自动部署到 NAS

---

## 📁 目录结构

```text
zhijianV1.1/
├── pb_hooks/               # PocketBase 业务钩子（JSVM）
│   ├── tasks.pb.js         #   任务/心愿状态机 + 积分发放
│   ├── wishes.pb.js
│   ├── points.pb.js        #   积分余额汇总
│   ├── pair.pb.js          #   配对 / 解绑
│   ├── recipes.pb.js       #   烹饪统计
│   ├── users.pb.js         #   注册即建 user_settings
│   ├── anniversaries.pb.js #   置顶唯一性
│   ├── anniversary_reminder.pb.js # 纪念日/生日微信提醒（每分钟检查、合并发送）
│   ├── notify.pb.js        #   企业微信推送接口
│   ├── travel.pb.js        #   旅行：MT Photos 足迹同步、缩略图代理、自定义封面、同步进度
│   └── auto_migrate.pb.js  #   启动自动建集合/补字段
├── src/
│   ├── modules/            # 业务模块（每个模块自带迁移、路由、菜单）
│   │   ├── tasks/  wishes/  dines/  recipes/
│   │   ├── wanders/  travel/  anniversaries/
│   │   ├── items/  todos/  points/  users/  settings/
│   │   ├── home/            #   首页聚合
│   │   ├── pair/            #   配对页
│   │   └── me/              #   我的（外观 / 消息推送 / 照片足迹 / 账号安全）
│   ├── components/
│   │   ├── common/          # 通用组件（表单页、图片、列表件…）
│   │   ├── interactive/     # 任务 / 心愿共用的互动项组件
│   │   ├── layout/          # AppShell + BottomNav
│   │   └── ui/              # shadcn/ui 组件
│   ├── hooks/               # 数据 hooks（余额、待确认数、最近动态…）
│   └── lib/                # 工具库（pocketbase、格式化、农历）
├── scripts/                 # 开发/调试/可选运维脚本（dev、缩略图预热、无头调试）
├── public/geo/              # 中国地级市 / 世界国家边界数据（旅行地图行政区填色）
├── deploy/                  # 部署文档
├── Dockerfile               # 单容器镜像（nginx + PocketBase）
├── docker-compose.yml       # NAS 部署用（只含 image，不构建）
├── docker-compose.build.yml # 本机构建用（只含 build）
├── nginx.conf               # 静态托管 + 反向代理
└── .github/workflows/       # 镜像构建流水线
```

**数据存放**：全部业务数据在 `data/pb_data`（数据库 + `storage/` 里的图片）。备份、迁移只需要这一个目录。

---

## 📄 致谢

本项目基于 [pocket-stack](https://github.com/citywill/pocket-stack) 脚手架搭建，遵循其 MIT 许可证（见 [LICENSE](./LICENSE)）。

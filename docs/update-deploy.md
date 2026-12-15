# EriseChat 更新与自行构建部署指南

> 适用版本：1.1.0+；部署方式：Docker Compose 单容器（见 [docs/deploy.md](deploy.md)）。
> 本文件解决一件事：**你在开发机改了代码，如何自己打源码包 → 上传 → 服务器重新构建部署 → 验证与回滚**。
> 端口约定：应用只用 6500–6600 区间，默认 **6580**（宿主机仅绑定 `127.0.0.1:6580`，可用 `ERISECHAT_PORT` 覆盖）。

---

## 0. 一句话流程

```text
开发机（Git 干净）→ bash infra/package-src.sh（固定产出 dist/erisechat-src.zip，同名覆盖）
      → scp dist/erisechat-src.zip chat:~/erisechat-src.zip（目标名固定）
      → 服务器解压替换 /opt/erisechat/src → sudo bash infra/docker/deploy.sh
      → 健康检查 /download / 登录验证；出问题按 §7 回滚
```

镜像构建会**重新编译 Web 前端与服务端并把 Web 产物打进镜像**，因此改任何前端/服务端代码都走同一流程；服务器上的 `/opt/erisechat/data`（SQLite + 文件 + 安装包）不会被重建过程删除。

---

## 1. 前提

- 服务器已按 [docs/deploy.md](deploy.md) §3 完成首次部署：`/opt/erisechat/{src,data,.env}` 存在，容器 `erisechat-server` 运行中；
- 开发机工作区干净（工作区改动不会进入源码包）：`git status --short` 无输出；
- 服务器环境（2026-10-29 已核查）：**Ubuntu Server 26.04.1 LTS**、**Docker Engine 29.1.3**、**Docker Compose 2.40.3**、Tailscale 1.104.4、UFW 已启用、DaoCloud 镜像加速生效；`curl` / `python3` 已装，**未装 `unzip`**（§3 用 python3 解压）；
- 权限：若 `docker ps` 报 `permission denied`，先 `sudo usermod -aG docker ggbond` 并重新登录；`sudo` 需要密码，命令前加 `sudo`；
- 配置项（JWT/SMTP/端口）在 `/opt/erisechat/.env`（权限 600），重新部署会**复用**该文件，不会被覆盖或自动迁移旧覆盖项（升级前必看 §1.1）；
- 数据升级前先备份（§5）；协议/库表只允许向后兼容增量（AGENTS.md §2.7）。

### 1.1 升级前检查现有 `.env` 是否残留显式覆盖

`deploy.sh` 只在 `.env` 不存在时创建它，已有文件不会被重写。新部署的 `.env` 不写入 `Jwt__ExpireDays`、`Jwt__RefreshTokenDays`、`App__MaxConnectionsPerUser`，不设时才使用 `appsettings.json` 的默认值（access token 3 天、刷新令牌 30 天滑动、每账号最多 3 台在线设备，设备上限允许 1~10）；旧 `.env` 中显式设置的值仍优先，不会随新版本默认值自动迁移。`deploy.sh` 仅在 `Call__TurnSharedSecret` 为空时自动补写 TURN 密钥与默认 URL（密钥已存在而 URL 缺失不会自动补）。

升级前在服务器上检查（不会打印密钥值）：

```bash
sudo grep -nE '^(Jwt__ExpireDays|Jwt__RefreshTokenDays|App__MaxConnectionsPerUser)=' /opt/erisechat/.env || true
sudo grep -n '^Call__TurnUrls__' /opt/erisechat/.env || true
sudo grep -c '^Call__TurnSharedSecret=.' /opt/erisechat/.env || true
```

- 其中 `Jwt__ExpireDays=30` 是旧示例的 access token 覆盖值；若希望按当前默认的 3 天生效，必须删除该行或改为 `3`。
- 需要调整刷新令牌天数或同时在线设备数时，显式写入 `Jwt__RefreshTokenDays=<天>`（最小 1）或 `App__MaxConnectionsPerUser=<1~10>`；未设置则用默认值。
- TURN：按 [docs/deploy.md](deploy.md) §3.7 核对 `Call__TurnUrls__0/1`、`Call__TurnSharedSecret` 和 `Call__TurnCredentialTtlSeconds`（可选，默认 3600）。若只看到 secret 而没有 `Call__TurnUrls__*`，自动追加不会触发；请按当前 `TURN_LISTEN_IP` 手动补齐两条 URL（或仅在确认可更换密钥时清空 secret 后重新部署，让 `deploy.sh` 重新生成），再验证。不要把 secret 值输出到终端或日志。

---

## 2. 开发机出源码包

在仓库根目录（本机 `D:\Code\EriseChat`）：

```bash
git status --short           # 必须干净
bash infra/package-src.sh    # 产出 dist/erisechat-src.zip（固定路径/固定名称，同名覆盖旧包）
```

- 脚本会 `git archive HEAD` 并对 `.sh`/`Dockerfile`/compose 做 LF 行尾自检，混入 CRLF 会直接失败；
- 产物固定为 `dist/erisechat-src.zip`（已 gitignore），**不需要关心提交号**；
- 包内含：`server/`、`apps/web/`、`apps/desktop/`、`apps/mobile/`、`infra/`、`docker-compose.yml`、`protocol/`、说明文档；
- 不包含：`node_modules/`、`dist/`、`data/`、`secrets.json`、`.env`、`docs/test/` 等（均已 gitignore）。

---

## 3. 上传并重新构建部署（命令固定，日常直接复用）

Windows 开发机（`ssh chat` 免密，别名见 `~/.ssh/config`）：

```powershell
# 1) 上传（固定目标路径/名称，覆盖服务器旧包）
scp dist/erisechat-src.zip chat:~/erisechat-src.zip
```

服务器上（`ssh chat` 登录后执行；旧源码会保留为 `src.old`）：

```bash
# 2) 解压替换 src（服务器无 unzip，用 python3；以下命令固定不变）
sudo bash -c 'set -e
  cd /opt/erisechat
  rm -rf src.new && mkdir -p src.new
  python3 -c "import zipfile; zipfile.ZipFile(\"/home/ggbond/erisechat-src.zip\").extractall(\"src.new\")"
  rm -rf src.old
  if [ -d src ]; then mv src src.old; fi
  mv src.new src
  chown -R root:root src
  echo "src 已更新"'

# 3) 一键构建部署（固定入口，不随提交变化）
sudo bash /opt/erisechat/src/infra/docker/deploy.sh
```

`deploy.sh` 会：准备/复用目录与 `.env` → `docker compose up -d --build` → 轮询 `http://127.0.0.1:6580/api/health` 直到就绪 → 打印容器状态与后续步骤。

验证：

```powershell
ssh chat "curl -fsS http://127.0.0.1:6580/api/health"   # version 应为本次发布版本
ssh chat "sudo bash -lc 'cd /opt/erisechat/src && docker compose ps && docker compose logs --tail=50 erisechat'"
```

> 说明：登录态/消息数据在 `/opt/erisechat/data`，重建容器不会丢失；容器内以非 root 用户 `erisechat`（UID/GID 1000，可用 `ERISECHAT_UID` 覆盖）运行，`deploy.sh` 会确保数据目录可写。
> 2026-10-29 首次 Docker 部署实测通过（`erisechat-server` healthy，`/api/health` 返回 `version 1.1.0`）。

---

## 4. 只改某一端时的差异

| 改动类型 | 做法 |
|---|---|
| Web 前端（`apps/web`） | 走 §2~§3 重新构建（Dockerfile 内会 `npm run build` 并打进镜像） |
| 服务端（`server/`） | 走 §2~§3 重新构建 |
| 协议 / 库表（`protocol/`、EF 迁移） | 走 §2~§3；容器启动自动执行迁移；**升级前先 §5 备份**，只做兼容增量 |
| 桌面 exe / Android APK | 不进 Docker：本地打包后 scp 到 `/opt/erisechat/data/downloads/`，`GET /download` 按文件名规则自动展示最新包 |
| 仅配置（SMTP/JWT/端口） | 编辑 `/opt/erisechat/.env` 后 `sudo SKIP_BUILD=1 bash /opt/erisechat/src/infra/docker/deploy.sh`（只重启，不重建） |

上传新安装包示例：
> 说明：本节及 §6 表中的 `1.1.1` 为**占位示例**，仅用于演示脚本参数；当前实际版本为 **1.3.0**。`APP_VERSION` 与产物文件名按实际发版版本替换。

```powershell
scp EriseChat-Setup-1.1.1.exe chat:/tmp/
ssh chat "sudo bash -lc 'mv /tmp/EriseChat-Setup-1.1.1.exe /opt/erisechat/data/downloads/ && chown 1000:1000 /opt/erisechat/data/downloads/* && ls -l /opt/erisechat/data/downloads/'"
```

---

## 5. 升级前备份（重要）

```powershell
# 1) 每天/升级前跑一次备份脚本（SQLite 在线快照 + files/downloads 打包，保留最近 30 份）
ssh chat "sudo ERISECHAT_DATA_DIR=/opt/erisechat/data ERISECHAT_BACKUP_DIR=/var/backups/erisechat bash /opt/erisechat/src/infra/backup.sh"

# 2) 备份产物确认
ssh chat "sudo ls -lt /var/backups/erisechat/ | head"
```

- 备份产物：`/var/backups/erisechat/erisechat-YYYYmmdd-HHMM.tar.gz`（默认保留 30 份；异机同步用 `ERISECHAT_REMOTE=user@host:/path`）；
- 需要 `sqlite3`（`sudo apt-get install -y sqlite3 rsync`）才能用 `VACUUM INTO` 生成一致快照；未安装时脚本报错并以非 0 退出，不会降级为文件拷贝，也不会生成备份（异机同步另需 `rsync`）；
- 每天自动备份可加 cron（详见 [docs/deploy.md](deploy.md) §6.1）；
- 恢复步骤见 [docs/deploy.md](deploy.md) §6（恢复演练属于 M6 事项，内测前至少手动演练一次）。

---

## 6. 版本号、端口与配置

| 项 | 怎么改 | 说明 |
|---|---|---|
| 镜像/发布版本 | `APP_VERSION=1.1.1 sudo -E bash infra/docker/deploy.sh` | compose 镜像 tag 与 `.env`/脚本默认值；同时记得同步源码里的版本号（F-27 流程） |
| 服务端口 | `/opt/erisechat/.env` 里 `ERISECHAT_PORT=6581`，或部署时 `ERISECHAT_PORT=6581 sudo -E bash infra/docker/deploy.sh` | 仅 6500–6600 区间；改完需同步更新 Tailscale Serve/Caddy 反代目标 |
| Tailscale Serve HTTPS | `sudo tailscale serve --bg --https=443 http://127.0.0.1:<端口>` | 查看：`tailscale serve status`；关闭：`tailscale serve reset` |
| SMTP / JWT | 编辑 `/opt/erisechat/.env`（600）后 `sudo SKIP_BUILD=1 bash /opt/erisechat/src/infra/docker/deploy.sh` | 配置变更必须重建容器；`docker compose restart` 不会重读 `.env`，密钥/口令不写入仓库、不打印到日志 |

---

## 7. 回滚

1. **代码回滚**：本地 `git checkout <旧提交>` → 按 §2 出包 → §3 重新部署（镜像重建）；
2. **数据回滚**：`sudo bash -lc 'cd /opt/erisechat/src && docker compose down'` → 用备份覆盖 `/opt/erisechat/data/chat.db` 与 `files/` → `docker compose up -d`；
3. **镜像回滚**：`docker images` 里保留的旧 `erisechat-server:<旧版本>` 可 `docker tag` 回目标版本后 `docker compose up -d`（不 `--build`）；旧源码目录 `src.old` 也可直接换回。

---

## 8. 每次更新后的验证清单

- [ ] `curl -fsS http://127.0.0.1:6580/api/health` 返回 200 且版本正确；
- [ ] `GET /download` 可打开，安装包链接 200（新包已上传时文件名为最新版本）；
- [ ] Web/桌面/手机登录、发消息、收图片/文件正常（至少两个客户端互发一轮）；
- [ ] `docker compose logs --tail=100 erisechat` 无异常堆栈；
- [ ] `ss -lntp | grep 6580` 只绑定在 `127.0.0.1`，公网未暴露；
- [ ] `/opt/erisechat/data` 未丢失（chat.db 存在、文件数量正常）。

---

## 9. 常见问题

| 现象 | 处理 |
|---|---|
| `port is already allocated` | 宿主端口被占：`sudo ss -lntp \| grep 6580` 找到进程，或换 `ERISECHAT_PORT` |
| 拉取基础镜像超时 | 用镜像加速：`DOTNET_REGISTRY=mcr.m.daocloud.io NODE_IMAGE=docker.m.daocloud.io/library/node:24-alpine sudo -E bash infra/docker/deploy.sh` |
| 构建后页面仍是旧版 | 清缓存重建：`cd /opt/erisechat/src && sudo docker compose build --no-cache && sudo docker compose up -d` |
| 容器反复重启 | `docker compose logs -f erisechat` 看堆栈；常见为 `.env` 缺 JWT 密钥或数据卷权限 |
| 改了端口但 HTTPS 打不开 | 同步更新 `tailscale serve` 目标后 `tailscale serve status` 复核 |
| 迁移报错/数据异常 | 立即停容器，按 §7 用备份恢复，再排查代码/迁移 |

---

## 10. 服务器目录速查

```text
/opt/erisechat/
├── src/                源码快照（deploy.sh 构建上下文；保留 src.old 供回滚）
├── data/
│   ├── chat.db         SQLite（WAL）
│   ├── files/          聊天图片与文件
│   ├── downloads/      安装包（GET /download 分发）
│   └── backups/        备份产物
└── .env                配置与密钥（600，不入库）
```

## 11. 从旧命名升级到 1.2.0（一次性迁移与回滚）

§3 的固定流程只对已使用新命名的部署生效。1.1.0 及更早的部署需先完成一次命名迁移，之后继续复用 §3 的日常流程。

| 步骤 | 操作 |
|---|---|
| 1. 备份 | 在旧部署根目录执行 `sudo bash src/infra/backup.sh`；另打包旧 `src/`、`.env` 与备份目录留存，作为回滚基线。 |
| 2. 停旧容器 | `sudo docker compose -f <旧部署根目录>/src/docker-compose.yml down`，确认旧容器与旧项目已停止。 |
| 3. 迁移目录与变量 | 旧部署根目录改名为 `/opt/erisechat`（数据目录随根目录改名，**内容不变**）；`.env`、cron 与 systemd 中的旧环境变量前缀统一改为 `ERISECHAT_*`；systemd 单元与 env 模板改用 `infra/erisechat.service`、`infra/docker/erisechat.env.example`。 |
| 4. 重建 | 按 §3 上传 `dist/erisechat-src.zip` 并替换 `/opt/erisechat/src`，执行 `sudo APP_VERSION=1.2.0 bash /opt/erisechat/src/infra/docker/deploy.sh`。 |
| 5. 健康检查 | 按 §3「验证」核对 `/api/health` 的 `version=1.2.0`、`docker compose ps` 与 `/download`。 |
| 6. 回滚 | 停新容器后把目录与 `.env` 变量名改回旧命名，用旧源码包与上一版本镜像 tag 按旧 compose 重建；`/opt/erisechat/data` 全程未改动，可用第 1 步备份恢复。完整清单见 [docs/deploy.md](deploy.md) §7.3。 |

> 1.2.0 的 JWT issuer/audience 与客户端 `appId` / `applicationId` 均已变更：**所有用户需重新登录**，Windows / Android 客户端需卸载重装。旧命名历史安装包不再被 `/download` 白名单识别，也不作为回滚路径。

---

> 首次部署、HTTPS 入口、SMTP 邮件通道、管理员提权、备份与恢复的完整步骤见 [docs/deploy.md](deploy.md)。

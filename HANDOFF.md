# 交接说明

这份说明写给接手 `minxiangnan/bitwarden-clients` 的人。内容按仓库里的脚本、清单和工作流核对过，不是上游 Bitwarden 的通用文档。产品说明的短版在 [README-zh-authenticator.md](README-zh-authenticator.md)。

当前已发布版本是 **1.3.47**，扩展清单是 **2026.12.4.1**。标签 `v-zh-authenticator-1.3.47` 的提交是 `402fb97e956b5a61463c042984518cda1db66221`。发布页是 `https://github.com/minxiangnan/bitwarden-clients/releases/tag/v-zh-authenticator-1.3.47`。

## 1. 这个 fork 是什么

这是 Bitwarden 客户端 monorepo 的简体中文浏览器扩展 fork，产品名是「Bitwarden 验证器版」。它把密码库自动填充和自建验证器放在同一个扩展里。数据在用户自己的服务器上，不走 Bitwarden 云。界面默认简体中文，和浏览器语言无关。

配合的服务端是 [minxiangnan/vaultwarden](https://github.com/minxiangnan/vaultwarden)。库存的上游 Vaultwarden 没有 `/api/authenticator`。没有这个接口时，底部导航不显示「验证器」；直接打开验证器页会写「当前服务器不支持验证器同步。」

安卓不在这个仓库里。对应工程是 [minxiangnan/bitwarden-android](https://github.com/minxiangnan/bitwarden-android)。扩展更新会跳过 `v-zh-authenticator-android*` 标签，见 `apps/browser/src/platform/update/extension-update.ts` 里的 `ANDROID_TAG_PREFIX`。

仓库很大，因为还留着上游的 web、desktop、cli。这个 fork 真正改过、发版时要看的目录：

| 路径 | 作用 |
| --- | --- |
| `apps/browser` | 扩展本体。Chrome / Edge 是 MV3，Firefox 构建脚本不设 `MANIFEST_VERSION`，走 MV2 |
| `apps/browser/src/authenticator` | 验证器列表、分组、与登录 TOTP 关联、二次认证标记 |
| `apps/browser/src/platform/update` | 检查更新、一键安装、扩展 ID |
| `apps/browser/src/autofill` | 填充、登录保存条、主机加端口、腾讯云、生成密码是否出现 |
| `apps/browser/helper` | 本地小助手（Go）和安装脚本 |
| `apps/browser/e2e-zh` | 本 fork 的 Playwright 套件 |
| `apps/browser/webpack/extension-public-key.js` | Chrome / Edge 固定扩展 ID 的公钥 |
| `apps/browser/src/_locales/zh_CN/messages.json` | 简体文案。自定义验证器文案只加在 `en` 和 `zh_CN` |
| `docs/dogfood` | 每个版本的真实走查 |
| `docs/zh-*.md` | 设计、分组、登录关联、登录矩阵 |
| `.github/workflows/zh-*.yml` | 本 fork 自己的三个工作流 |

## 2. 本地环境和构建

Node 版本钉在仓库根的 `.nvmrc`，内容是 `v24`。工作流用这个文件选 Node，然后在仓库根执行 `npm ci`。

在仓库根：

```bash
npm ci
```

Chrome 和 Edge 的生产包在 `apps/browser`：

```bash
cd apps/browser
npm run build:prod:chrome
npm run build:prod:edge
```

这两条对应 `package.json` 里的脚本。它们都设置 `NODE_ENV=production`、`MANIFEST_VERSION=3`，以及 `NODE_OPTIONS=--max-old-space-size=8192`。产物目录是 `apps/browser/build`。下一次构建会覆盖这个目录。要同时留下 Chrome 和 Edge 时，先把 `build` 复制出去，再打下一个包。

开发时监听：

```bash
cd apps/browser
npm run build:watch:chrome
npm run build:watch:edge
```

打成 zip（清单在 zip 根上，脚本是 `apps/browser/scripts/compress.sh`）：

```bash
cd apps/browser
npm run dist:chrome
npm run dist:edge
npm run dist:firefox
```

zip 落在 `apps/browser/dist/`，文件名是 `dist-chrome.zip`、`dist-edge.zip`、`dist-firefox.zip`。Firefox 脚本不设 `MANIFEST_VERSION=3`。

单元测试在 `apps/browser`：

```bash
cd apps/browser
npx jest src/platform/update/extension-update.spec.ts src/platform/update/extension-id.spec.ts --no-coverage
```

小助手：

```bash
sh apps/browser/helper/check-ps1.sh
cd apps/browser/helper
go test ./...
```

`check-ps1.sh` 要求每个 `*.ps1` 以 UTF-8 BOM（`ef bb bf`）开头，BOM 之后只能是 ASCII。`go test ./...` 用的是 `apps/browser/helper/go.mod`，Go 1.22。

加载未打包的扩展：

1. 解压 zip，或直接用 `apps/browser/build`。目录里要能直接看到 `manifest.json`。
2. 打开 `chrome://extensions` 或 `edge://extensions`，打开开发者模式。
3. 第一次点「加载已解压的扩展程序」，选中这个目录。
4. 以后更新覆盖同一文件夹再点刷新。不要解压到新文件夹再加载一次，否则会留下两份。
5. 不要把 zip 拖进扩展页。

Firefox：`about:debugging#/runtime/this-firefox`，临时载入解压目录里的 `manifest.json`。临时载入在浏览器完全退出后失效。

## 3. 两个版本号

用户看见的产品版本是 `1.3.x`，Git 标签是 `v-zh-authenticator-1.3.x`。扩展清单版本是 `YYYY.M.D.N`，四个数字都要小于 65536，Chrome 用它判断哪一次构建更新。当前清单是 `2026.12.4.1`，意思是 2026-12-04 的第 1 个构建。同一天再发一版时只加最后一位。

发版时这两处一起改：

| 文件 | 改什么 |
| --- | --- |
| `apps/browser/src/platform/update/extension-update.ts` | `AUTHENTICATOR_RELEASE_VERSION`，产品版本 |
| `apps/browser/src/platform/update/extension-update.spec.ts` | 同一字符串的断言 |
| `apps/browser/package.json` | `"version"`，清单版本 |
| `apps/browser/src/manifest.json` | `"version"`，Firefox 用的 MV2 模板 |
| `apps/browser/src/manifest.v3.json` | `"version"`，Chrome / Edge 用的 MV3 模板 |
| `README-zh-authenticator.md` | 只改开头那句里的产品版本、标签和清单版本 |

不要改历史走查 `docs/dogfood/1.3.*` 里的旧版本号。不要改已经发出的标签。

## 4. 发版

### 分支和合并

功能放在从 `main` 拉出的分支上，开 Pull Request，目标是 `main`。正文用 `.github/PULL_REQUEST_TEMPLATE.md` 的三节：Tracking、Objective、Screenshots。这个 fork 的验证器改动用中文标题，没有 Jira 编号。

合并必须是 merge commit，不要 squash，不要 rebase 掉分支历史。合并说明用：

```text
Merge pull request #N from minxiangnan/<branch>

Co-authored-by: minxiangnan <minxiangnan@users.noreply.github.com>
```

本地对应：

```bash
git checkout main
git pull origin main
git merge --no-ff <branch>
git push origin main
```

### 标签

标签名是 `v-zh-authenticator-1.3.x`。打在功能提交上，不打在后面的纯文档提交上。推上去之前，这个提交必须已经是 `origin/main` 的祖先。工作流 `.github/workflows/zh-authenticator.yml` 会再查一次 `git merge-base --is-ancestor HEAD origin/main`，不在 `main` 上就失败。

```bash
git fetch origin main
git merge-base --is-ancestor <功能提交> origin/main
git tag -a v-zh-authenticator-1.3.x <功能提交> -m "v-zh-authenticator-1.3.x"
git push origin v-zh-authenticator-1.3.x
```

不要移动、删除或覆盖已有标签。带注释的标签对象和它指向的提交不是同一个 SHA。看提交用：

```bash
git rev-parse 'v-zh-authenticator-1.3.47^{}'
```

`1.3.46` 的提交仍是 `b4186331b30dbfc361b5761a8c51d302de3c79ef`。

### GitHub Actions

本 fork 自己的工作流有三个。文件在仓库里，Actions API 上这三个工作流的 run 总数目前是 0。不要把「工作流文件存在」写成「CI 已经绿过」，也不要干等它们。

| 工作流 | 文件 | 何时跑 | 实际做什么 |
| --- | --- | --- | --- |
| 验证器版 | `.github/workflows/zh-authenticator.yml` | 推送 `v-zh-authenticator-*`，或手动 | `npm ci`，再 `npm run dist:chrome`、`dist:edge`、`dist:firefox`。zip 改名为 `zh-authenticator-{chrome,edge,firefox}-<清单版本>.zip`，作为 Actions artifact 上传。不创建 GitHub Release，不移动标签 |
| 验证器小助手脚本 | `.github/workflows/zh-helper-ps1.yml` | 改 `apps/browser/helper/**` 的 PR 或 `main`，或手动 | Ubuntu 上跑 `sh apps/browser/helper/check-ps1.sh` 和 `go test ./...`。`windows-latest` 上 `go build -o zh-authenticator-helper.exe .`，再用 PowerShell 5.1 跑 `ps1-windows.ps1` |
| 验证器端到端 | `.github/workflows/zh-authenticator-e2e.yml` | PR 或手动 | 拉官方镜像 `vaultwarden/server:testing`，跑 `node apps/browser/e2e-zh/seed.mjs`，再 `npm run build:prod:chrome` 和 `npx playwright test -c apps/browser/e2e-zh/playwright.config.ts` |

官方镜像没有 `/api/authenticator`。验证器功能的真实走查要用 `minxiangnan/vaultwarden`，见第 7 节。

上游还有 `build-browser.yml`、`lint.yml`、`test.yml` 等。它们不是这条验证器发版线。

### 14 个发布资产

GitHub Release 是手动创建的，不由上面的工作流创建。一键更新下载的是这些文件，不是 Actions artifact 那个 `zh-authenticator-chrome-<清单版本>.zip`。小助手只接受 `bitwarden-authenticator-<产品版本>-<浏览器>.zip`，见 `apps/browser/helper/update.go` 的 `zipName`。

当前 1.3.47 的 14 个资产：

| 文件 | 是什么 |
| --- | --- |
| `bitwarden-authenticator-1.3.47-chrome.zip` | Chrome 扩展，清单在 zip 根上 |
| `bitwarden-authenticator-1.3.47-edge.zip` | Edge 扩展 |
| `bitwarden-authenticator-1.3.47-firefox.zip` | Firefox 扩展，清单里没有 `key` |
| `install-helper.ps1` | Windows 安装小助手。UTF-8 BOM，其后 ASCII |
| `install-helper.sh` | macOS / Linux 安装小助手 |
| `uninstall-helper.ps1` | Windows 卸载 |
| `uninstall-helper.sh` | macOS / Linux 卸载 |
| `diagnose-helper.ps1` | 读注册表、清单、exe 的 SHA256，并做一次带 `--parent-window=0` 的握手 |
| `zh-authenticator-helper-windows-amd64.exe` | Windows 小助手 |
| `zh-authenticator-helper-linux-amd64` | Linux x86_64 |
| `zh-authenticator-helper-linux-arm64` | Linux arm64 |
| `zh-authenticator-helper-darwin-amd64` | macOS Intel |
| `zh-authenticator-helper-darwin-arm64` | macOS Apple 芯片 |
| `SHA256SUMS` | 上面 13 个文件的校验。不要给 `SHA256SUMS` 自己写一行 |

校验格式是 `sha256sum` 能读的：十六进制摘要、空白、文件名。小助手用字段切分，`install-helper.ps1` 同样接受。仓库里没有一条脚本把这五个二进制一起编出来。Windows 工作流只编出测试用的 `zh-authenticator-helper.exe`。要自己编发布用的文件，在 `apps/browser/helper` 里按文件名设置 `GOOS` 和 `GOARCH`，例如：

```bash
cd apps/browser/helper
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o zh-authenticator-helper-linux-amd64 .
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -o zh-authenticator-helper-windows-amd64.exe .
```

其余三个是 `linux/arm64`、`darwin/amd64`、`darwin/arm64`。小助手源码没变时，沿用上一版已经发出的五个二进制，不要假装重新编译过。

### 发布说明和核对

说明用短中文，写用户能看懂的变化、清单版本和扩展 ID。扩展把说明正文放进更新对话框，会去掉标题符号和表格行，并截到大约 280 字，见 `notesFromBody`。

创建发布用 GitHub Release，标签必须已经存在。核对用 API，不要凭网页印象：

```bash
curl -fsSL \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/minxiangnan/bitwarden-clients/releases/tags/v-zh-authenticator-1.3.47
```

要看的字段：`tag_name`、`draft` 为 false、`prerelease` 为 false、`assets` 正好 14 个，并且名字和上表一致。扩展自己拉的列表地址是 `https://api.github.com/repos/minxiangnan/bitwarden-clients/releases`，常量 `RELEASES_URL`。

## 5. 更新

扩展打开设置页时，五分钟内不重复请求 GitHub。后台闹钟是六小时。常量是 `SETTINGS_UPDATE_CACHE_MS` 和 `UPDATE_CHECK_INTERVAL_MS`。缓存键是 `chrome.storage.local` 的 `zhAuthenticatorUpdate`。用户点「立即检查」会带 `force: true`。

发现新版本之后有两条路：

- 小助手已连接：按钮是「立即更新」。再点对话框里的「立即更新」。小助手下载对应浏览器的 zip 和 `SHA256SUMS`，核对摘要，确认新旧清单的名字和公钥（或 Firefox 的 gecko id）一致，然后覆盖已经记录的扩展目录，写入 `zh-applied.json`。扩展重新打开后，底部出现「已更新到 x.y.z」。这次写入只碰扩展目录，不替换已经装上的小助手 exe。要换 exe，得重新运行 `install-helper.ps1` 或 `install-helper.sh`。
- 小助手没连上：按钮是「下载更新」。用户自己解压，覆盖原来的文件夹，再在扩展页点刷新。文案在 `UPDATE_STEPS`。

小助手只从 `https://github.com/minxiangnan/bitwarden-clients/releases/download/v-zh-authenticator-<版本>/` 下载。主机名不对就拒绝。

安装和诊断：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-helper.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\diagnose-helper.ps1
```

找不到扩展目录时：

```powershell
powershell -ExecutionPolicy Bypass -File .\install-helper.ps1 --path C:\extension
```

```bash
bash install-helper.sh
bash install-helper.sh --path /解压后的扩展文件夹
bash uninstall-helper.sh
```

Native Messaging 主机名是 `com.minxiangnan.zhauthenticator`。Windows 上 exe 装到 `%LOCALAPPDATA%\bitwarden-authenticator-helper\zh-authenticator-helper.exe`。日志在 `%LOCALAPPDATA%\zh-authenticator\helper.log`，不写 stdout。Chrome 启动时会在扩展来源后面加 `--parent-window=<hwnd>`。第一个参数是允许的扩展来源时，必须按协议回话，不能把多出来的参数当成未知命令。

握手是小端 uint32 长度加上 UTF-8 JSON `{"command":"status"}`。扩展目录还没记下来时，返回 `{"ok":false,"code":"missing-path"}`。

没有单独的更新清单文件。更新源就是 GitHub Releases。扩展按标签 `v-zh-authenticator-X.Y.Z` 选最新稳定版，跳过草稿、预发布和 `v-zh-authenticator-android*`。zip 名字里带 `chrome`、`edge` 或 `firefox` 就会被当成对应浏览器的包。

## 6. 扩展 ID 不能变

Chrome 和 Edge 的 ID 是 `pchdkkpmcahbbojjppmjjcfnnpdlajak`。它由公钥派生，和文件夹路径无关。公钥在 `apps/browser/webpack/extension-public-key.js` 的 `CHROME_EXTENSION_PUBLIC_KEY`。`apps/browser/webpack/manifest.js` 的 `applyStableExtensionId` 只把它写进 Chrome 和 Edge 的清单。Firefox 清单不写 `key`，gecko id 是 `{c3a91f20-7e4b-4d88-9a16-5e8b2d0c6f41}`，在 `manifest.json` 和 `manifest.v3.json` 的 `__firefox__browser_specific_settings`。

构建后的 Chrome / Edge 清单里，`key` 长度是 392，前缀是 `MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA53lc`。小助手用同一份公钥和 gecko id 拒绝身份不同的 zip，见 `apps/browser/helper/identity.go`。

不要做这些事：

- 不要换公钥，不要把私钥放进仓库。匹配的私钥不在这个仓库里。
- 不要删掉 Chrome / Edge 清单里的 `key`。
- 不要改 Firefox 的 gecko id。
- 不要让一键更新覆盖到另一份扩展目录。
- 发版后核对 ID 和公钥前缀。对不上就不要把这个包交给用户。

`apps/browser/src/platform/update/extension-id.spec.ts` 会断言派生出的 ID。

## 7. 走查

每个发出去的版本都要有 `docs/dogfood/<版本>.md`，里面是真人在浏览器里走过的结果，不是只贴单元测试。至少包括：

- 从上一版一键更新。发布必须已经存在，再点「立即更新」。记下大概秒数、清单版本、公钥前缀、扩展 ID，以及弹窗底部的「已更新到 x.y.z」。
- `chrome://extensions` 卡片上不能出现「错误」或 Errors 按钮。检查视图里有 service worker 和 `popup/index.html` 是正常的。
- 这次改动的真实页面。截图放在 `docs/dogfood/<版本>/`。不要把密码、验证码、密钥放进截图或文档。

最近一次的写法见 `docs/dogfood/1.3.47.md`。2026-12-04 的整页验收在 `docs/dogfood/acceptance-2026-12-04.md`。

已经用过的环境：

- 浏览器是 Linux 上的 Chrome，扩展以未打包方式加载。一键更新覆盖的是这一个目录。
- 密码库走查用过一台没有 `/api/authenticator` 的服务器。对这个接口，未实现时是 404。
- 验证器列表、备注、拖动、分组、登录关联，用的是 `minxiangnan/vaultwarden` 的 Linux 二进制 `v-zh-authenticator-1.2.2`（发布资产里的 `vaultwarden-linux-x86_64`）。`v-zh-authenticator-1.2.3` 的 GitHub Release 没有二进制。未登录访问 `/api/authenticator` 应是 401，不是 404。
- 仓库内套件是 `apps/browser/e2e-zh`。种子脚本是 `node apps/browser/e2e-zh/seed.mjs`，读 `ZH_E2E_SERVER`、`ZH_E2E_EMAIL`、`ZH_E2E_PASSWORD`。不要把账号文件或脚本里的默认口令写进文档。这个脚本有一行 `createRequire("/workspace/package.json")`，不在那个路径时会失败。

走查通过后再把文档提交到 `main`。文档提交不要移动已经打好的版本标签。

## 8. 已经定下的产品行为

这些是用户定过的，修别的东西时不要改回去。

- 颜色在 `docs/zh-design-system.md`。页面 `#FBF6EF`，卡片 `#FFFDF9`，主按钮 `#C2552D`，正文 `#3B2A22`，验证码 `#BA4E29`。最深的字色是 `#2B1E19`。不要纯黑，不要系统蓝，不要冷灰。深色主题也用暖色，不要 `#000`。
- 会话超时默认是「从不」。新账户登录或创建之后就是这个值，除非用户在设置里改过。代码在 `apps/browser/src/background/main.background.ts`，默认参数是 `VaultTimeoutStringType.Never`。关掉浏览器再打开，密码库保持解锁。
- 删除登录、文件夹、附件、验证码，吊销 MCP 令牌，注销，以及「此网站永不」，都要再确认一次。危险按钮在右边，焦点在「取消」。入口是 `libs/components/src/dialog/destructive-dialog.ts` 的 `destructiveDialogOptions`。
- 同一账户的变更走服务器的 `/notifications/hub`。保存带上读到的 `revisionDate`。服务器已经有更新时拒绝这次写入。离线时只能看和复制，不能改。
- 保存条只在真正的登录提交之后出现。「保存登录」和「更新密码」不要出现在搜索框、设置页或注册页。判断在 `apps/browser/src/autofill/utils/login-prompt.ts`。
- 普通登录页不要出现「填充已生成的密码」。一个密码框加上用户名或「登录」文字就是登录表单，哪怕 `autocomplete` 写成 `new-password`。注册、修改密码、重置密码仍然可以生成。逻辑在 `apps/browser/src/autofill/utils/generated-password-offer.ts`。
- 「主机」匹配包含有效端口。`192.168.11.11:8081` 和 `:8082` 是两个主机。没写端口时 http 按 80、https 按 443。没写协议的地址仍只比主机。实现是 `libs/common/src/platform/misc/utils.ts` 的 `hostAndPort` 和 `sameHostAndPort`。条目自己的规则优先于全局。
- 腾讯云子账号登录后，同一标签页接下来的二次验证页要记住刚才那条登录，并填入它的 TOTP。记忆只在内存里，大约 5 分钟，见 `apps/browser/src/autofill/services/recent-login-memory.ts`。`www` 忽略，非 80/443 的端口要一致。
- 密码库列表、当前页可填充列表、内联菜单里，开了二次认证的登录有一枚 14px 盾牌时钟。描边 `#C2552D`，填充 `#FFFDF9`，读屏是「已开启二次认证」。三种情况算开启：登录项自己有 TOTP；验证器有一条关联到这个登录；或者验证器名称和登录用户名相同并且主机也对得上。只对上主机、对不上账号，不标。支付卡不标。代码在 `apps/browser/src/authenticator/second-factor.ts`。
- 验证器列表按自定义顺序。长按大约 0.4 秒再拖。短按复制验证码。分组是搜索框下面的横向标签。不支持 `/api/authenticator` 时隐藏底部标签，页面和保存失败都用「当前服务器不支持验证器同步。」，不要说成网络错误。

## 9. 踩过的坑

- Windows PowerShell 5.1 会用系统 ANSI 代码页读没有 BOM 的脚本。简体中文环境是代码页 936。UTF-8 的中文句号末字节是 `0x82`，会被当成双字节的头，把后面的引号吃掉。所以 `apps/browser/helper/*.ps1` 必须有 BOM，而且 BOM 后面是 ASCII。中文用码点拼，见 `install-helper.ps1` 开头的注释。`.gitattributes` 把这些文件标成 `eol=crlf`。
- 1.3.44 之前，小助手把 Chrome 附加的 `--parent-window` 当成未知命令，还没读 stdin 就退出。Chrome 显示英文的 native messaging host 通信错误。安装脚本当时只传来源，所以安装能过、使用失败。现在来源后面可以有额外参数。诊断用 `diagnose-helper.ps1`，日志在 `helper.log`。
- 只更新扩展不会换 exe。用户机器上的小助手仍是上次安装的那一份。
- 上游 Vaultwarden 和官方镜像 `vaultwarden/server:testing` 对 `/api/authenticator` 返回 404。端到端工作流用的就是这个镜像。不要用它的结果宣称验证器同步已经测过。
- `v-zh-authenticator-1.2.3` 没有 Linux 二进制。要在本机起我们的服务端，用 1.2.2 的 `vaultwarden-linux-x86_64`，或自己从 `minxiangnan/vaultwarden` 的 `main` 编译。
- 扩展页上的图标请求有时会因 `Cross-Origin-Resource-Policy` 得到 404。这不是 Errors 按钮，不要为了它改别的行为。
- 一键更新测完之后，`zhAuthenticatorAnnouncedUpdate` 等于新版本。同一版本不会再弹「已更新到」。要再看这条提示，得清这个键和 `zhAuthenticatorAppliedUpdate`。
- 带注释的标签 `git rev-parse <tag>` 给出的是标签对象，不是提交。比较历史时加 `^{}`。
- 这个 fork 的三个 `zh-*.yml` 工作流在 Actions API 里还没有 run。发版核对以 GitHub Release API 和浏览器里的一键更新为准。不要写「windows-latest 已通过」，除非那一次 run 真的出现在 API 里。
- `apps/browser/e2e-zh/seed.mjs` 写死了 `createRequire("/workspace/package.json")`。换机器时这条路径可能不存在。

还要用户在真实设备上确认的：

- Windows Chrome 里小助手的安装和握手。这里只能用脚本和 wine 看协议，不能代替一台 Win11。
- 小助手断开时的「下载更新」。已连接时按钮是「立即更新」，点不到下载那条。
- 安卓的主机加端口。`docs/dogfood/1.3.39.md` 记录过：安卓在 `CipherMatchingManagerImpl` 里自己比网址，当时只有两边都写了端口才比端口。这个仓库没有安卓代码。动手之前先读 [minxiangnan/bitwarden-android](https://github.com/minxiangnan/bitwarden-android) 的现状，不要沿用过期结论。那边最新标签是 `v-zh-authenticator-android-1.1.18`。

## 10. 相关仓库

| 仓库 | 关系 |
| --- | --- |
| [minxiangnan/vaultwarden](https://github.com/minxiangnan/vaultwarden) | 服务端。实现 `/api/authenticator` 和 `/api/mcp/*`。部署说明在该仓库的 `docs/zh-authenticator-deploy.md`。扩展通过 ApiService 访问的路径是 `/authenticator` 和 `/mcp/...`，拼在服务器的 `/api` 下面 |
| [minxiangnan/bitwarden-android](https://github.com/minxiangnan/bitwarden-android) | 安卓客户端。标签前缀是 `v-zh-authenticator-android-`，扩展更新会跳过。颜色和验证器顺序要和这边一致，但代码不在本仓库 |
| 上游 `bitwarden/clients` | 这个 monorepo 的来源。web、desktop、cli 仍在树里。验证器发版不要顺手改它们 |

服务端需要 `DOMAIN` 等于浏览器里填写的地址，`ENABLE_WEBSOCKET=true`，反向代理把 `/notifications/hub` 升级成 WebSocket。公网和局域网要用受浏览器信任的 HTTPS。只有本机的 `localhost` 和 `127.0.0.1` 可以用 HTTP。自签证书如果没装进系统，扩展后台的保存请求不会跟着网页的「忽略证书错误」一起放过。

扩展在服务器返回 404 时把验证器标成不支持：`isAuthenticatorUnsupported` 只认 HTTP 404。其他失败仍是「无法保存到服务器，请检查网络后重试。」

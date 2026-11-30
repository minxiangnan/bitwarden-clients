# 登录页回归矩阵

共 161 行。其中 35 行的字段来自这次或上一版实际打开的页面，其余是夹具。

钥匙、填充、首次保存和改密更新都在单元测试里断言。`live` 表示测试用的是抓到的真实字段。扩展未登录时不会画橙色钥匙，所以这些行不是钥匙截图。

「首次保存」是这个用户名还没有登录项时出现「保存」。「改密更新」是同一网站、同一用户名、密码不同时出现「更新密码」。密码在点提交、点按钮或按回车时立刻读走，不等 2 秒轮询。页面马上跳走或把表单从页面里删掉，用的也是这一下读到的值。只有用户名、还没有密码框的步骤写成 Password step：用户名先记下，密码那一步再提示。

用户名这一步还没有密码框时，邮箱类型、`autocomplete=username/email`、单独的手机号或账号提示，以及页面上唯一的非搜索输入，都会挂上钥匙。页面上已经有密码框时，靠近密码的那个文本框是填充目标；旁边的账号或租户框有自己的钥匙，但不会被当成第二个用户名。验证码（含「验证码」和 `one-time-code`）和搜索框不是登录框。

HTTP 基本认证是浏览器自己的对话框，页面里没有输入框，行内钥匙无法画上去。扩展仍可通过 `webRequest.onAuthRequired` 回答挑战：恰好一条登录项匹配，每条网址都选了明确的匹配方式，没有主密码二次验证，并且全局或该登录项打开了 HTTP 身份验证。这种对话框不会走页面上的保存或更新提示。

## Identity

| Site                                           | Icon         | Fill                | Save on first login | Update on changed password | Evidence | Note                                                                                                                          |
| ---------------------------------------------- | ------------ | ------------------- | ------------------- | -------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Google                                         | Pass         | Pass                | Pass                | Pass                       | live     |                                                                                                                               |
| Microsoft, Outlook, and Azure portal           | Pass         | Pass                | Pass                | Pass                       | live     |                                                                                                                               |
| Apple ID                                       | Pass         | Pass                | Pass                | Pass                       | fixture  |                                                                                                                               |
| Microsoft loginfmt while it is still type=text | Pass         | Username step       | Password step       | Password step              | fixture  |                                                                                                                               |
| Generic two-step login                         | Pass         | Pass                | Pass                | Pass                       | fixture  |                                                                                                                               |
| Change password (old / new / confirm)          | —            | —                   | —                   | Pass                       | fixture  | Update lists the logins whose current password is the old one. Otherwise every login with a different password can be picked. |
| 确认密码                                       | No login key | Not the fill target | —                   | —                          | fixture  | Negative check. A confirm-password box is not the login password.                                                             |

## Banks and payments

| Site             | Icon | Fill | Save on first login | Update on changed password | Evidence | Note |
| ---------------- | ---- | ---- | ------------------- | -------------------------- | -------- | ---- |
| PayPal           | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 支付宝           | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 招商银行         | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 工商银行 web     | Pass | Pass | Pass                | Pass                       | fixture  |      |
| Stripe dashboard | Pass | Pass | Pass                | Pass                       | live     |      |
| Wise             | Pass | Pass | Pass                | Pass                       | live     |      |

## E-commerce

| Site           | Icon | Fill          | Save on first login | Update on changed password | Evidence | Note                                                            |
| -------------- | ---- | ------------- | ------------------- | -------------------------- | -------- | --------------------------------------------------------------- |
| Amazon         | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                 |
| 淘宝           | Pass | Pass          | Pass                | Pass                       | live     |                                                                 |
| 京东           | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                 |
| 拼多多商家后台 | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                 |
| 抖店后台       | Pass | Username step | Password step       | Password step              | live     | Loaded page is the SMS form. The code box is not a login field. |
| 有赞           | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                 |
| Shopify admin  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                 |
| eBay           | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                 |

## Cloud and DevOps

| Site                                         | Icon | Fill          | Save on first login | Update on changed password | Evidence | Note                                                                                      |
| -------------------------------------------- | ---- | ------------- | ------------------- | -------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| AWS console root                             | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| AWS IAM                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| GCP                                          | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| Cloudflare                                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Docker Hub                                   | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| npm                                          | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Vercel                                       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| DigitalOcean                                 | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Stack Overflow                               | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| OpenAI                                       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 阿里云 main                                  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 阿里云 RAM                                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 腾讯云 main                                  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 腾讯云 subAccount                            | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| 华为云 IAM                                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 火山引擎                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 七牛                                         | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 又拍云                                       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Gitee                                        | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| Azure                                        | Pass | Pass          | Pass                | Pass                       | live     | Same login.microsoftonline.com form captured for Microsoft.                               |
| Oracle Cloud                                 | Pass | Username step | Password step       | Password step              | live     | Captured tenancy box. The site search on the same page is ignored.                        |
| Oracle Cloud IDCS                            | Pass | Pass          | Pass                | Pass                       | fixture  | Identity-domain username and password after the tenancy step.                             |
| Linode                                       | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| Vultr                                        | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Hetzner                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Heroku                                       | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| Netlify                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Railway                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Render                                       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Supabase                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Firebase                                     | Pass | Pass          | Pass                | Pass                       | live     | Console sign-in uses the accounts.google.com form captured for Google.                    |
| MongoDB Atlas                                | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Sentry                                       | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| Datadog                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| New Relic                                    | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Bitbucket                                    | Pass | Pass          | Pass                | Pass                       | live     | Atlassian account form, captured from bitbucket.org.                                      |
| Coding.net                                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 阿里云效                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Tencent CODING                               | Pass | Pass          | Pass                | Pass                       | fixture  | Account form used by CODING. Coding.net is listed separately.                             |
| SonarQube                                    | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| GitLab self-hosted                           | Pass | Pass          | Pass                | Pass                       | fixture  | Same field names as gitlab.com.                                                           |
| Gitea                                        | Pass | Pass          | Pass                | Pass                       | live     |                                                                                           |
| Rancher                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| KubeSphere                                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Argo CD                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| MinIO                                        | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| RabbitMQ                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Kafka UI                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Elastic Cloud                                | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Nexus                                        | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Artifactory                                  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Apollo                                       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| XXL-Job                                      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Yapi                                         | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Metabase                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Superset                                     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| Jumpserver                                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| 堡垒机                                       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                           |
| GitHub                                       | Pass | Pass          | Pass                | Pass                       | live     | login and password captured from github.com/login.                                        |
| GitLab                                       | Pass | Pass          | Pass                | Pass                       | fixture  | gitlab.com was behind a challenge during this run. Field names match the self-hosted row. |
| Tencent sub-account with s_url               | Pass | Pass          | Pass                | Pass                       | live     | Same sub-account fields as the page without s_url.                                        |
| Tencent sub-account password still type=text | Pass | Pass          | Pass                | Pass                       | live     | Placeholder 请输入登录密码 before the type flips. The save prompt reads that text box.    |

## Office and SaaS

| Site                   | Icon | Fill          | Save on first login | Update on changed password | Evidence | Note                                                                                        |
| ---------------------- | ---- | ------------- | ------------------- | -------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| Dropbox                | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Slack                  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Notion                 | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Atlassian / Jira       | Pass | Pass          | Pass                | Pass                       | live     |                                                                                             |
| 飞书                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 钉钉管理后台           | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 企业微信管理后台       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Office 365             | Pass | Pass          | Pass                | Pass                       | live     | Same login.microsoftonline.com form captured for Microsoft.                                 |
| Zoom                   | Pass | Pass          | Pass                | Pass                       | live     |                                                                                             |
| Teams web              | Pass | Pass          | Pass                | Pass                       | live     | Same login.microsoftonline.com form captured for Microsoft.                                 |
| Figma                  | Pass | Pass          | Pass                | Pass                       | live     |                                                                                             |
| Canva                  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Trello                 | Pass | Pass          | Pass                | Pass                       | live     | Atlassian account form, captured from trello.com.                                           |
| Asana                  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Monday                 | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| ClickUp                | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| Airtable               | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 金山文档               | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 腾讯文档               | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 石墨                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 语雀                   | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 印象笔记               | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |
| 企业邮箱 exmail.qq.com | Pass | Username step | Password step       | Password step              | live     | Phone and mailbox account boxes were on the loaded page. The SMS code is not a login field. |
| 阿里企业邮箱           | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                                             |

## Social and media

| Site         | Icon | Fill          | Save on first login | Update on changed password | Evidence | Note                                                           |
| ------------ | ---- | ------------- | ------------------- | -------------------------- | -------- | -------------------------------------------------------------- |
| Facebook     | Pass | Pass          | Pass                | Pass                       | live     |                                                                |
| X / Twitter  | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| LinkedIn     | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| Netflix      | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| Discord      | Pass | Pass          | Pass                | Pass                       | live     |                                                                |
| Reddit       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| Instagram    | Pass | Pass          | Pass                | Pass                       | live     |                                                                |
| TikTok       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| YouTube      | Pass | Pass          | Pass                | Pass                       | live     | Sign-in uses the accounts.google.com form captured for Google. |
| Telegram web | Pass | Username step | Password step       | Password step              | fixture  | The one-time code is not a login field.                        |
| 小红书       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| 抖音         | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| 快手         | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| 豆瓣         | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |
| 头条号       | Pass | Pass          | Pass                | Pass                       | fixture  |                                                                |

## China mail and social

| Site                      | Icon | Fill | Save on first login | Update on changed password | Evidence | Note |
| ------------------------- | ---- | ---- | ------------------- | -------------------------- | -------- | ---- |
| QQ / 腾讯邮箱 iframe      | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 微信公众平台              | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 163 / 126 网易邮箱 iframe | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 百度                      | Pass | Pass | Pass                | Pass                       | fixture  |      |
| CSDN                      | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 知乎                      | Pass | Pass | Pass                | Pass                       | fixture  |      |
| 微博                      | Pass | Pass | Pass                | Pass                       | fixture  |      |
| B站                       | Pass | Pass | Pass                | Pass                       | live     |      |

## Domains and hosting

| Site              | Icon | Fill | Save on first login | Update on changed password | Evidence | Note                                                                     |
| ----------------- | ---- | ---- | ------------------- | -------------------------- | -------- | ------------------------------------------------------------------------ |
| GoDaddy           | Pass | Pass | Pass                | Pass                       | fixture  | The live host returned Access Denied, so this row stays on saved markup. |
| Namecheap         | Pass | Pass | Pass                | Pass                       | live     |                                                                          |
| 万网 / 阿里云域名 | Pass | Pass | Pass                | Pass                       | fixture  | Domain console uses the Aliyun account form.                             |
| DNSPod            | Pass | Pass | Pass                | Pass                       | fixture  |                                                                          |
| 西部数码          | Pass | Pass | Pass                | Pass                       | fixture  |                                                                          |

## CMS and admin

| Site               | Icon | Fill | Save on first login | Update on changed password | Evidence | Note                                                            |
| ------------------ | ---- | ---- | ------------------- | -------------------------- | -------- | --------------------------------------------------------------- |
| WordPress wp-login | Pass | Pass | Pass                | Pass                       | live     | login.wordpress.org. The fields have no autocomplete attribute. |
| Discuz             | Pass | Pass | Pass                | Pass                       | fixture  |                                                                 |
| Joomla             | Pass | Pass | Pass                | Pass                       | fixture  |                                                                 |
| Drupal             | Pass | Pass | Pass                | Pass                       | fixture  |                                                                 |
| Ghost              | Pass | Pass | Pass                | Pass                       | fixture  |                                                                 |

## Self-hosted admin

| Site                                     | Icon | Fill | Save on first login | Update on changed password | Evidence | Note                                                                               |
| ---------------------------------------- | ---- | ---- | ------------------- | -------------------------- | -------- | ---------------------------------------------------------------------------------- |
| 宝塔面板                                 | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| 1Panel                                   | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Grafana                                  | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Jenkins                                  | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Harbor                                   | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Nacos                                    | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Zabbix                                   | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Kibana                                   | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Portainer                                | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| phpMyAdmin                               | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| router admin                             | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| raw-IP intranet form                     | Pass | Pass | Pass                | Pass                       | fixture  |                                                                                    |
| Generic iframe login                     | Pass | Pass | Pass                | Pass                       | fixture  | Trigger script is all_frames in both manifests. The bar is drawn in the top frame. |
| Open shadow DOM, including a late attach | Pass | Pass | Pass                | Pass                       | fixture  | A closed shadow root is still not visible.                                         |

## HTTP basic auth

| Site                        | Icon        | Fill                          | Save on first login | Update on changed password | Evidence | Note                                                                  |
| --------------------------- | ----------- | ----------------------------- | ------------------- | -------------------------- | -------- | --------------------------------------------------------------------- |
| Prometheus                  | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |
| Alertmanager                | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |
| Elasticsearch               | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |
| Nginx                       | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |
| Traefik                     | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |
| Caddy                       | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |
| Generic intranet basic auth | Unavailable | Challenge, one eligible login | Unavailable         | Unavailable                | fixture  | Native browser dialog. No HTML input, so the inline key is not drawn. |

# 个人版部署与数据接入

## 1. 在自己的服务器上运行

使用常驻 Node.js 24 进程和可持久化的磁盘，应用单实例运行。GitHub 仓库存放代码，GitHub Pages 不能运行此后台。云端演示预览也不适合生产提醒。

```sh
npm ci
npm run build
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

在服务器本地把生成的随机串填入 `.env` 的 `APP_PASSWORD`。建议用密码管理器保存。按需要重复生成独立的接收令牌。不要把这些值发送到聊天或 GitHub。

- `PUSH_SUBJECT` 填写 `mailto:` 加自己的有效邮箱，用作 Web Push 联系方式。留空时仅有站内提醒。
- 保留 `HOST=127.0.0.1`、`PORT=3000`、`ALLOW_HTTP_LOCAL=0`。运行 `npm start`，设置系统服务或进程管理器在重启时启动。若仅在本机浏览器测试 HTTP，可临时设置 `ALLOW_HTTP_LOCAL=1`，该模式固定只监听回环地址。
- 使用自己的 HTTPS 域名反向代理至 `127.0.0.1:3000`。例如下面的 Caddy 配置需替换域名。只向外开放代理，禁止直接访问数据库和配置目录。

```caddy
orders.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

在手机和电脑用同一个 HTTPS 网址登录。iPhone 需 iOS 16.4 或以上，使用 Safari 分享菜单添加到主屏幕并从图标打开。安卓与桌面可在支持的浏览器里安装。分别在「提醒设置」开启本机通知，再点「发送测试」。手机锁屏后也要试一次。

后台约每 20 秒检查时限，前端约每 15 秒刷新。已接入的数据发生变化时会尝试立即发送。每台设备单独记录发送结果，同一批多条提醒合并。推送服务接受请求后不代表设备一定展示，离线、省电或系统权限均可能影响送达。已处理只显示当前仍满足条件的记录。失效订阅会移除。服务重启需重新登录。

正式数据库 `data/private.sqlite` 包括订单、VAPID 私钥和订阅地址。使用受限目录和加密备份，服务停止后备份整个 data 目录。已签收、已取消且 90 天未更新的订单会定期清理，提醒标识和发送记录另存，按自己的保留政策清理备份。使用独立域名，避免与其他站点共用同一来源。

## 2. 先用 CSV 关联

「订单关联 → 导入 CSV → 下载空白模板」。使用 UTF-8，长单号必须按文本保存，勿用科学计数法。下列均为虚构示例，时间需换成真实值。

```csv
shop,id,title,created,deadline,hdd,pdd,paid,sent,status,tracking,updated
kids,TEST1001,童装短袖,2025-04-01 08:30,2025-04-03 16:00,HDD1001,250401-00000001,2025-04-01 09:10,0,pending,,2025-04-01 09:10
women,TEST1002,女装衬衫,2025-04-01 10:00,2025-04-03 16:00,HDD1002,250401-00000002,2025-04-01 11:20,1,shipped,MYTEST1002,2025-04-02 14:00
```

| 字段 | 说明 |
| --- | --- |
| shop、id | 必填。kids 为童装，women 为女装。id 为 TikTok 订单号。二者共同确定记录 |
| title、created、deadline | 商品简称、下单时间、卖家中心发货截止时间。未填下单时间时使用首次录入时间，可能产生新单提示 |
| hdd、pdd、paid、sent | 货叮咚单号、拼多多订单号、实际付款时间、商家发货标记（0 或 1） |
| status、tracking | 末端履约状态与运单号。pending 待发货，shipped 运输中，out 派送中，failed 派送失败，delivered 已签收，cancelled 已取消 |
| updated | 源数据实际更新时间，建议填写。时间支持本地 YYYY-MM-DD HH:mm、带时区的 ISO 8601、Unix 秒或毫秒 |

单次不超过 2,000 行和 900 KB。空列保留原值，整批校验失败时回滚。每笔 TikTok 订单当前支持一张采购单、一张货叮咚单和一个末端运单，拆包或多供应商订单请另行核对。请勿按买家姓名匹配。

## 3. TikTok Shop

在 [TikTok Shop Partner Center](https://partner.tiktokshop.com/) 核实马来西亚站的订单和物流权限。仅拥有卖家中心登录或货叮咚店铺授权时，可以先使用第 4 节。

1. 在官方应用流程中分别授权两家店，取得 access token 和 shop cipher。填入 `TT_APP_KEY`、`TT_APP_SECRET` 以及 `KIDS_TT_TOKEN`、`KIDS_TT_CIPHER`、`WOMEN_TT_TOKEN`、`WOMEN_TT_CIPHER`。切勿互换店铺。此版本只消费已签发令牌，未提供 OAuth 页面或自动续期。
2. 配置更新后重启。默认每 60 秒查询一次，可用 `POLL_SECONDS` 调整，最短 30 秒。首次回查近 7 天更新，之后从成功时间前 120 秒增量读取。请求使用 `POST /order/202309/orders/search`，排除未付款与暂挂状态。上线时用真实样单核对 `rts_sla_time` 或 `ship_by_time` 的节点语义。缺失时须补录。程序保守地将待揽收和部分发货保留为待完成，可能需要按站点履约节点调整。
3. 有权限并核实返回格式后再设置 `TT_TRACKING=1`。物流读取尝试 `GET /logistics/202309/orders/{order_id}/tracking`，每轮每店最多 10 单，轮转查询。按 `data.tracking` 中的 `description` 和 `update_time` 判断，未覆盖的语言或承运商事件需补充映射。轮询能发现仍未解决的首次失败，若两次轮询间已重派，可能错过该提醒。
4. 本项目不会自动修改外部订单。「平台连接」显示最近同步状态。API 版本、字段和权限需以账号当前文档为准。过期、限流、权限不足时先处理异常并到卖家中心确认订单。

## 4. 货叮咚与拼多多

登录[货叮咚](https://www.huodingdong.com/mcp.html)，在「系统 → 开放平台」查看当前账号可用的服务、授权方式、店铺编号与订单查询字段。确认能否同时获得 TikTok 订单号、采购单号、拼多多付款时间、商家发货状态、末端轨迹和实际发货截止时间。

### 4.1 检查 MCP 目录

[官方教程](https://www.huodingdong.com/help/settings/340.html)给出的地址为 `https://mcp.huodingdong.com/mcp`，使用 Streamable HTTP 和 `X-Mcp-Key`。本机版的操作见[Windows 说明](windows.md)。也可在个人版服务器的私有 `.env` 设置 `HDD_MCP_KEY` 后重启，登录后点「平台连接 → 管理 → 检测货叮咚连接」。托管版的检测只使用服务端全局密钥。演示环境不提供输入密钥的表单。

检测通过 MCP 握手和分页的 `tools/list` 列出工具，不调用业务工具。报告列出所有工具的只读声明、可识别的字段结构和按关键词推测的类别。报告不包含字段值。Windows 本机版另有需单独确认的单店结构核验，具体步骤见 [Windows 说明](windows.md)。请使用权限尽可能小的账号。请勿将真实密钥或检测报告推到 GitHub。

### 4.2 个人服务器通用同步

以下说明用于服务器的通用读取器。Windows 本机版另有单独授权的固定订单查询功能，见 [Windows 说明](windows.md)。本机版对未声明只读的订单工具，需外部核实、只读子账号和本机明确确认，且只接受固定平台、时间、分页和店铺参数。通用读取器与单条字段核验仍要求明确的只读标记。

仅适用于已人工确认只读、可按店铺及更新起点返回完整增量列表的工具。需要先核对工具说明、参数单位、输出路径和真实状态值。目录的只读标记是服务端提示，不能代替账号权限控制和人工确认。

- `HDD_MCP_KEY` 为两店共用密钥，也可分别使用 `KIDS_HDD_MCP_KEY`、`WOMEN_HDD_MCP_KEY` 覆盖。每个店铺分别配置 `KIDS_HDD_SHOP` 或 `WOMEN_HDD_SHOP`。服务端会拒绝同一个 ID 同时绑定两店。
- `HDD_MCP_TOOL` 填写已确认的确切工具名。程序每次同步前检查工具目录，只允许同名唯一、明确标注 `readOnlyHint: true` 且未标注破坏性操作的工具。缺少只读提示时保持停用，改用 CSV 或已验证的自有适配服务。
- `HDD_MCP_ARGS` 依据实际参数配置 JSON。例如 `{"shopId":"{shop}","updatedFrom":"{since}"}`，占位符必须是完整值，分别替换为店铺 ID 字符串和 Unix 秒。这两个参数名只是示例。填写时用单引号包住整个 JSON。
- `HDD_MAP` 使用下方示例的映射格式，依据实际返回的 structuredContent 或单个 JSON 文本块修改。必须确认一次查询能覆盖全部增量，如有更多页标记请配置 `more`。返回存在后续页时会拒绝写入，避免错误推进游标。拆包、按件返回、分页或需组合多个查询的接口须另做适配。
- 两家店的工具、参数、店铺编号及映射尚未验证前，请保持 `HDD_MCP_TOOL` 和 `HDD_MCP_ARGS` 为空。配置全局密钥本身不会启用轮询。开启后默认每 60 秒轮询一次，请根据账号限额调整。

### 4.3 其他接入方式

内置读取器适合返回完整增量列表的 HTTPS GET + Bearer 服务。下面是**自有适配服务的示例契约**，不是货叮咚官方接口地址。若账号需要签名、分页或其他字段，请先按官方文档在可信服务中转换，或采用第 5 节。

```dotenv
HDD_URL=https://erp-adapter.example.com/orders?shop={shop}&since={since}
HDD_MAP='{"rows":"data.rows","more":"data.hasMore","store":"shopId","id":"platformOrder","title":"name","created":"createdAt","updated":"changedAt","deadline":"dispatchBy","hdd":"erpOrder","pdd":"purchaseOrder","paid":"purchasePaidAt","sent":"supplierState","sentMap":{"WAIT":false,"SENT":true},"status":"deliveryState","statusMap":{"WAIT":"pending","HANDOVER":"shipped","ATTEMPT_FAILED":"failed","SIGNED":"delivered","CANCELLED":"cancelled"}}'
```

分别填写 `KIDS_HDD_SHOP`、`KIDS_HDD_TOKEN`、`WOMEN_HDD_SHOP`、`WOMEN_HDD_TOKEN`。只使用自己核实的可信域名，服务端会把对应令牌发往该地址。`{since}` 为 Unix 秒。接入服务须在响应前汇总分页，数据不全时返回错误。每条记录必须有来源店铺编号、TikTok 订单号和更新时间。两条渠道同时启用时，确保时限与状态字段含义一致。

未确认拼多多个人买家账号有可用的订单接口。可在 [拼多多](https://mobile.yangkeduo.com/) 或 App 复制单号与付款时间后录入。支持 Web Share Target 的已安装 PWA 可从分享的文本提取形如 `250401-00000001` 的候选单号，需手动确认。无同步源时，商家发货后要手动更新，否则提醒可能已过时。请勿提供个人 Cookie、验证码或客户收货资料。

## 5. 自有适配服务推送事件

所有密钥都留在自己的服务器。`POST /api/bridge/{source}/{shop}` 只接收经过自己服务验证和转换的数据，不直接接收厂商原始回调。上游签名校验由适配服务按厂商文档完成。`shop` 为 kids 或 women，`source` 为 tt、hdd、pdd 或 tracking。每个通道配置自己的随机 Bearer 密钥，例如 `KIDS_PDD_BRIDGE`，至少 32 个字符。未设置时该通道关闭。

```sh
curl --fail-with-body -X POST 'https://orders.example.com/api/bridge/pdd/kids' \
  -H "Authorization: Bearer ${KIDS_PDD_BRIDGE}" \
  -H 'Content-Type: application/json' \
  --data '{"id":"TEST1001","pdd":"250401-00000001","sent":true,"updated":"2025-04-02T12:00:00+08:00"}'
```

请求字段同 CSV，但 sent 为 JSON 布尔值，updated 必填。tt 和 hdd 可建立关联，pdd 必须匹配同店已关联的两张订单，tracking 只能更新已有订单为 out、failed、delivered。发送实际更新时间，不使用回放时间。收到旧事件或同时间戳的重复事件会忽略，冲突的采购单号需手动核实。

## 6. 上线核验

先用两店各一张不含个人信息的测试单。核对订单号、支付时间、时区、时限和关联，模拟一次超时以及随后正常发货，确认手机和电脑各收到一次提醒。再检查首派失败、重派、签收和评分记录。在核实持续同步稳定以前，保留平台原生提醒。


## 7. 构建 Windows 本机包

安装依赖并构建前端后，下载 [Node.js v24.22.3 Windows x64](https://nodejs.org/dist/v24.22.3/node-v24.22.3-win-x64.zip)，按[官方摘要](https://nodejs.org/dist/v24.22.3/SHASUMS256.txt)校验并解压。在项目根目录运行以下命令。输出目录必须尚不存在，脚本会验证 node.exe 的 SHA-256 并复制运行时及第三方许可。

```sh
node scripts/windows.mjs /path/to/node-v24.22.3-win-x64 portable
```

只打包**尚未启动过**的输出目录，以免带入本机数据库。

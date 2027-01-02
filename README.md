# nebulanodejs

在词库中嵌入 Node.js 运行时：执行 JS 代码、求值表达式、读写全局变量、调用 JS 函数与模块，并让 Node.js 与词库互相回调的扩展库。

- 版本：2.0.0
- 地址：`github.com/cjxpj/nebula-nebulanodejs`
- 适配：星云引擎适配版本 9
- 依赖：系统已安装 Node.js（`node` 在 PATH，或用 `$nebulanodejs.设置程序$` 指定可执行文件；建议 Node.js 18+）
- 许可：MIT

## 功能特性

- **常驻桥接**：`资源/桥.js` 拉起 Node.js 子进程，标准输入 / 输出换行 JSON 通信，首次调用自动启动
- **双向互操作**：执行（支持 `await`）/ 求值 / 读写 `globalThis` / 调用 JS 函数与 npm 模块（ESM 自动走动态 `import()`），词库与 Node.js 互相回调（Promise 化）
- **结构化值转换**：JSON ↔ JS 按规范转换，`Date` / `Map` / `Set` / `Error` 有映射规则，函数、`Buffer`、`Promise` 等以引用对象往返传递
- **可捕获超时**：默认 30000ms，超时抛 `nebulanodejs：等待 Node.js 响应超时（N 毫秒）`

## 安装

面板「库管理」搜索安装本库，然后在词库中引入（函数统一写 `$nebulanodejs.函数$`）：

```n
$引入 nebulanodejs$
```

库内部通过 `资源/桥.js` 启动常驻 Node.js 子进程，用标准输入 / 输出上的换行 JSON 通信；首次调用时自动启动，也可显式 `$nebulanodejs.启动$`。

## 快速开始

```n
$引入 nebulanodejs$

[f]main
信:$nebulanodejs.启动$
$打印 运行时=%信.version%$
和:$nebulanodejs.执行 "return 40 + 2"$
$打印 和=%和%$
积:$nebulanodejs.求值 "6 * 7"$
$打印 积=%积%$
$nebulanodejs.设置全局 "factor" 3$
倍:$nebulanodejs.求值 "factor * 14"$
$打印 倍=%倍%$
$nebulanodejs.执行 "globalThis.add = (a, b) => a + b"$
加:$nebulanodejs.调用 "add" [1,2]$
$打印 加=%加%$
$nebulanodejs.关闭$
```

Node.js 默认占用标准输出做通信，`console.log` / `process.stdout.write` 会被桥接为日志帧，以 `[nebulanodejs] ...` 输出；Node 进程的 stderr 也按同样前缀输出。

## 函数一览

| 函数 | 说明 |
| --- | --- |
| `$nebulanodejs.执行 代码 [参数JSON] [超时毫秒]$` | 执行 JS 代码块（可用 `return` / `await`），返回结果；可读 `args`（JS 数组，从 `args[0]` 开始）、`callback`、`nebula`、`require` |
| `$nebulanodejs.执行回调 代码 参数JSON 回调 [超时毫秒]$` | 执行 JS 代码块并把词库回调注入为 `callback` 函数（返回 Promise） |
| `$nebulanodejs.求值 表达式 [超时毫秒]$` | 求值 JS 表达式并返回结果 |
| `$nebulanodejs.获取全局 名称 [超时毫秒]$` | 读取 `globalThis` 全局变量，`名称` 支持点路径（如 `Math.PI`） |
| `$nebulanodejs.设置全局 名称 值 [超时毫秒]$` | 设置 `globalThis` 全局变量（单个键；值为 `null` 时删除） |
| `$nebulanodejs.全局 [超时毫秒]$` | 读取 `globalThis` 快照：普通值按 JSON 返回，函数、循环引用等以引用对象返回 |
| `$nebulanodejs.调用 目标 [参数JSON] [超时毫秒]$` | 调用 JS 函数：`目标` 可为全局名 / 点路径（如 `Math.max`）或函数引用对象 |
| `$nebulanodejs.调用回调 目标 参数JSON 回调 [超时毫秒]$` | 调用 JS 函数并把词库回调作为实参传入；参数里写 `"@回调"` 可指定位置 |
| `$nebulanodejs.要求 模块名 [超时毫秒]$` | 加载 Node.js 模块（`require` / ESM），返回模块导出值 |
| `$nebulanodejs.设置路径 路径$` | 设置模块搜索目录（多个目录用系统路径分隔符）；留空恢复当前目录 |
| `$nebulanodejs.注册回调 名称 回调$` | 注册词库回调，JS 侧用 `await nebula.call(名称, ...)` 调用 |
| `$nebulanodejs.注销回调 名称$` | 注销已注册的词库回调 |
| `$nebulanodejs.启动$` | 启动桥接进程并完成握手，返回 `{version, pid, cwd, execPath, platform, arch}` |
| `$nebulanodejs.关闭$` | 结束 Node.js 子进程并清理运行期状态 |
| `$nebulanodejs.状态$` / `$nebulanodejs.配置$` | 当前状态（是否启动 / 程序 / 超时 / 版本 / 路径）与配置 |
| `$nebulanodejs.设置程序 路径$` | 设置 `node` 可执行文件，留空恢复 `node` |
| `$nebulanodejs.设置超时 毫秒$` | 默认单次调用超时，默认 30000，非正数恢复默认 |

`执行` / `求值` / `调用` 的结果按 JSON 解析成词库结构化值；JS 返回 `undefined` 时得到空串，抛错时按 `nebulanodejs：错误信息` 抛到词库。

## 值转换

- Nebula → JS：按 JSON 转换；`null` 原样传入。词库里的引用对象（含 `$nebula_ref` 字段）会还原成对应的 JS 函数 / 对象 / 模块。
- JS → Nebula：字符串 / 数字 / 布尔 / 数组 / 普通对象按 JSON 返回；`undefined` 返回空串；`NaN` / `Infinity` 转 `null`；`BigInt` / `Symbol` 转文本。
- `Date` 转 ISO 字符串，`RegExp` 转文本，`Error` 转 `{name, message}`，`Map` 转对象，`Set` 转数组。
- 函数、循环引用、`Buffer` / TypedArray、`Promise` 等非 JSON 值会以引用对象返回（形如 `{"$nebula_ref":"r1","$nebula_type":"function"}`），可以直接作为 `$nebulanodejs.调用$` 的目标或再次作为参数传回 JS。
- 引用对象保留在桥接进程内，`关闭` 或重启后失效；`$nebula_ref` 为协议保留字段。

## 回调

两种方式把词库函数交给 Node.js 执行：

1. **作为调用参数**（`调用回调` / `执行回调`）：`执行回调` 把回调注入为代码块里的 `callback`；`调用回调` 把回调作为 JS 函数实参传入，参数 JSON 里写 `"@回调"` 可指定位置，否则追加到末尾。
2. **按名称注册**（`注册回调` / `注销回调`）：JS 里用 `await nebula.call('名称', ...参数)` 调用；`nebula.log(...)` 输出日志。

JS 侧收到的回调函数返回 Promise：需要返回值时写 `await callback(...)` / `await nebula.call(...)`；在 `async` 函数里直接 `return callback(...)` 也会自动等待结果。回调在 Nebula 后台任务里执行，回调里可以再次调用 `$nebulanodejs.执行$` / `$nebulanodejs.调用$`；回调抛错会作为 JS 侧 Promise 拒绝抛出。

```n
$引入 nebulanodejs$

[函数]翻倍 值
[%值%*2]

[f]main
和:$nebulanodejs.执行回调 "return await callback(21)" [] %函数@翻倍%$
$打印 回调返回=%和%$
$nebulanodejs.关闭$
```

## 说明与边界

- 需要引擎的「进程执行」能力（内部用 `$创建终端$` 拉起 Node.js）；沙箱开启时需在执行器上显式开启进程执行。
- Node.js 子进程拥有与主程序相同的用户权限，可执行任意 JS / 访问网络与文件；只对可信脚本使用。
- 默认超时 30000 毫秒；超时抛出 `nebulanodejs：等待 Node.js 响应超时（N 毫秒）`，迟到的响应会被忽略。
- Node.js 是异步运行时：回调与 `nebula.call` 返回 Promise；不要在同步 JS 代码里直接拿回调返回值而不 `await`。
- 返回的函数 / 对象引用保留在桥接进程内，引用对象不能跨重启使用；`关闭` 后旧引用失效。
- `$nebulanodejs.设置路径 路径$` 用于 `要求` 与 `require`：可传单个目录，或用系统路径分隔符连接多个目录（Windows `;`、其它平台 `:`）；留空恢复为进程当前目录。`要求` 支持本地文件（自动尝试 `.js` / `.cjs` / `.mjs` / `.json`）、目录入口和 npm 包；`.mjs` 或 ESM 模块自动走动态 `import()`。
- `$nebulanodejs.全局$` 会包含 Node.js 标准全局对象（`process`、`console` 等），结果较大且含循环引用；只读少数变量时优先用 `获取全局`。
- 同一库同一时间只有一个桥接进程；`设置程序` 在运行中修改会先关闭旧进程，下次调用重启生效。
- 详见库文档：`管理面板/文档/`；回归用例：`_测试/基础.n`。

## 许可

MIT，详见 [LICENSE](LICENSE)。

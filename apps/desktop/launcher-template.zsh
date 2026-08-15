#!/bin/zsh
# Continuum desktop launcher.
#
# Source of truth: `apps/desktop/launcher-template.zsh`. It becomes
# `Continuum.app/Contents/MacOS/Continuum` when `scripts/build-desktop-app.ts`
# substitutes the project-root and root-binding placeholders below with the
# canonical repository path and its unsigned-local-v1 binding.
#
# Responsibilities: resolve Node >= 24, read the non-secret live identity
# record, start the loopback-only API/Web surface when it is not already
# running, wait for its health verdict, then open the browser UI. When the
# surface is already running it offers open / stop / cancel.
#
# Boundaries: this launcher never reads the Minds Builder API key and starts
# a surface that cannot spend Cognition — live spends stay behind the CLI's
# explicit consent flags. It refuses to stop a process on the configured port
# that is not the Continuum API entry, and it never deletes data.
#
# Test hooks: CONTINUUM_LAUNCHER_DRY_RUN=1 prints the resolved plan and exits
# without side effects; CONTINUUM_LAUNCHER_NO_DIALOG=1 routes messages to
# stderr instead of dialogs (dry-run implies no dialogs);
# CONTINUUM_LAUNCHER_NO_OPEN=1 prints the URL instead of opening a browser;
# CONTINUUM_LAUNCHER_ACTION=open|stop chooses the running-server action
# without a dialog (headless verification and scripted stops);
# CONTINUUM_LAUNCHER_FORBID_GUI=1 is a fixture-only tripwire: if a test ever
# reaches a real osascript/open boundary it emits gui_attempt_blocked instead.
set -u
setopt NO_BG_NICE

REPO_ROOT=__CONTINUUM_PROJECT_ROOT__
AUTHORITATIVE_ROOT_BINDING=__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__
IDENTITY_FILE="$REPO_ROOT/data/live/live-identity.json"
API_MAIN="$REPO_ROOT/apps/api/dist/src/main.js"
LOG_DIR="$HOME/Library/Logs/Continuum"
LOG_FILE="$LOG_DIR/api.log"
RUN_DIR="$HOME/Library/Application Support/Continuum"
PID_FILE="$RUN_DIR/api.pid"
DRY_RUN="${CONTINUUM_LAUNCHER_DRY_RUN:-0}"
NO_DIALOG="${CONTINUUM_LAUNCHER_NO_DIALOG:-$DRY_RUN}"
STATUS_PROTOCOL="continuum.local-api.status.v1"
STATUS_SERVICE_ID="continuum-local-api"
PID_PROTOCOL="continuum.desktop.pid.v1"
PROCESS_TITLE_PREFIX="continuum-desktop-"
PORT=8787
VERIFIED=0
RUNNING=0
RUNNING_PID=""
STATUS_TOKEN=""
STATUS_BODY=""
API_PID=""
READY_ATTEMPTS="${CONTINUUM_LAUNCHER_READY_ATTEMPTS:-40}"
FORBID_GUI="${CONTINUUM_LAUNCHER_FORBID_GUI:-0}"

COMPUTED_ROOT_BINDING="sha256:$(/usr/bin/printf 'continuum.authoritative-root-binding.v1\0%s' "$REPO_ROOT" | /usr/bin/shasum -a 256 | /usr/bin/awk '{print $1}')"
if [ "$COMPUTED_ROOT_BINDING" != "$AUTHORITATIVE_ROOT_BINDING" ]; then
  print -ru2 -- '{"outcome":"launcher_blocked","problem":"authoritative root binding mismatch","remediation":"rebuild the registered Continuum launcher from its authoritative root"}'
  exit 2
fi

gui_attempt_blocked() {
  print -ru2 -- "{\"outcome\":\"gui_attempt_blocked\",\"operation\":\"$1\"}"
  exit 97
}

show_dialog() {
  [ "$NO_DIALOG" = "1" ] && { print -ru2 -- "$1"; return 0 }
  [ "$FORBID_GUI" != "1" ] || gui_attempt_blocked "osascript"
  /usr/bin/osascript - "$1" <<'APPLESCRIPT' >/dev/null 2>&1
on run argv
  display dialog (item 1 of argv) with title "Continuum" buttons {"好"} default button 1 with icon caution
end run
APPLESCRIPT
}

blocked() {
  # $1 problem, $2 remediation — keep both free of double quotes.
  print -ru2 -- "{\"outcome\":\"launcher_blocked\",\"problem\":\"$1\",\"remediation\":\"$2\"}"
  [ "$NO_DIALOG" = "1" ] || show_dialog "$1"$'\n\n'"$2"
  exit 2
}

node_major() { "$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null }

find_node() {
  typeset -a candidates
  candidates=("$HOME/.local/bin/node" "/opt/homebrew/bin/node" "/usr/local/bin/node")
  typeset from_path
  from_path="$(command -v node 2>/dev/null || true)"
  [ -n "$from_path" ] && candidates+=("$from_path")
  typeset candidate major
  for candidate in "${candidates[@]}"; do
    [ -x "$candidate" ] || continue
    major="$(node_major "$candidate")"
    [[ "$major" = <-> ]] || continue
    if (( major >= 24 )); then
      print -r -- "$candidate"
      return 0
    fi
  done
  return 1
}

identity_field() {
  # $1 node, $2 field name; prints the string/number value or nothing.
  "$1" -e 'const fs=require("node:fs");try{const parsed=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const value=parsed[process.argv[2]];if(typeof value==="string"||typeof value==="number")process.stdout.write(String(value));}catch{}' "$IDENTITY_FILE" "$2"
}

probe_status() {
  /usr/bin/curl --silent --fail --max-time 2 --connect-timeout 1 \
    --noproxy '*' --header 'Accept: application/json' \
    "http://127.0.0.1:$PORT/api/status" 2>/dev/null || true
}

# Read the stable machine contract, never human-facing prose. Output is
# `<integrity flag>|<desktop token>`; a malformed or non-ready response emits
# nothing and therefore cannot claim the port as Continuum.
parse_status() {
  "$NODE" -e '
    let raw = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { raw += chunk; });
    process.stdin.on("end", () => {
      try {
        const value = JSON.parse(raw);
        const service = value?.service;
        if (
          service?.protocol !== process.argv[1] ||
          service?.id !== process.argv[2] ||
          service?.ready !== true
        ) process.exit(1);
        const token = service.desktopInstanceToken;
        if (
          token !== null &&
          token !== undefined &&
          (typeof token !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(token))
        ) process.exit(1);
        const verified = value?.store?.authorityIntegrity === "verified" ? "1" : "0";
        process.stdout.write(`${verified}|${token ?? ""}`);
      } catch {
        process.exit(1);
      }
    });
  ' "$STATUS_PROTOCOL" "$STATUS_SERVICE_ID"
}

# `lsof -iTCP:<port>` also reports wildcard listeners. Parse its field output
# and accept exactly one PID whose bound address is literally 127.0.0.1.
loopback_listener_pid() {
  /usr/sbin/lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -Fpn 2>/dev/null | \
    "$NODE" -e '
      let raw = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => { raw += chunk; });
      process.stdin.on("end", () => {
        let current = null;
        const matches = new Set();
        for (const line of raw.split(/\r?\n/u)) {
          if (line.startsWith("p") && /^p[0-9]+$/u.test(line)) current = line.slice(1);
          if (line === `n127.0.0.1:${process.argv[1]}` && current !== null) matches.add(current);
        }
        if (matches.size === 1) process.stdout.write([...matches][0]);
      });
    ' "$PORT"
}

# `ps command` is locale-rendered and cannot round-trip a Chinese repository
# path under LANG=C. Bind the exact ASCII process title separately, then prove
# the executable mapping is the same Node binary by real path.
process_executable_matches() {
  /usr/sbin/lsof -nP -a -p "$1" -d txt -Fn 2>/dev/null | \
    "$NODE" -e '
      const fs = require("node:fs");
      let raw = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => { raw += chunk; });
      process.stdin.on("end", () => {
        let expected;
        try { expected = fs.realpathSync(process.argv[1]); } catch { process.exit(1); }
        for (const line of raw.split(/\r?\n/u)) {
          if (!line.startsWith("n")) continue;
          try {
            if (fs.realpathSync(line.slice(1)) === expected) process.exit(0);
          } catch {}
        }
        process.exit(1);
      });
    ' "$NODE"
}

process_title_matches() {
  /bin/ps -ww -o command= -p "$1" 2>/dev/null | \
    "$NODE" -e '
      let raw = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => { raw += chunk; });
      process.stdin.on("end", () => {
        if (raw.trimEnd() === process.argv[1]) process.exit(0);
        process.exit(1);
      });
    ' "$2"
}

refresh_status() {
  typeset parsed listener
  STATUS_BODY="$(probe_status)"
  parsed="$(print -rn -- "$STATUS_BODY" | parse_status 2>/dev/null || true)"
  RUNNING=0
  RUNNING_PID=""
  STATUS_TOKEN=""
  VERIFIED=0
  case "$parsed" in
    [01]'|'*)
      listener="$(loopback_listener_pid)"
      if [[ "$listener" = <-> ]]; then
        RUNNING=1
        RUNNING_PID="$listener"
        VERIFIED="${parsed%%|*}"
        STATUS_TOKEN="${parsed#*|}"
      fi
      ;;
  esac
}

open_ui() {
  if [ "$VERIFIED" != "1" ]; then
    show_dialog "警告：Store 完整性状态不是 verified。请先在界面查看原因；完整性未恢复前不要写入权威数据。"
  fi
  if [ "${CONTINUUM_LAUNCHER_NO_OPEN:-0}" = "1" ]; then
    print -r -- "{\"outcome\":\"would_open\",\"url\":\"http://127.0.0.1:$PORT/\",\"integrityVerified\":$VERIFIED}"
    return 0
  fi
  [ "$FORBID_GUI" != "1" ] || gui_attempt_blocked "open"
  /usr/bin/open "http://127.0.0.1:$PORT/"
}

stop_server() {
  typeset ownership pid token process_title i second_pid second_parsed
  refresh_status
  [ "$RUNNING" = "1" ] || blocked "没有找到结构化声明且仅监听 127.0.0.1:$PORT 的 Continuum API" "服务可能已停止，或该端口不属于 Continuum"
  [ -e "$PID_FILE" ] || blocked "缺少启动器 PID 所有权记录，拒绝停止 PID $RUNNING_PID" "只能停止由本启动器产生且实例 token 匹配的进程"
  [ ! -L "$PID_FILE" ] || blocked "PID 所有权记录是符号链接，拒绝跟随" "移除不安全链接并重新启动 Continuum"
  ownership="$("$NODE" -e '
    const fs = require("node:fs");
    try {
      const value = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      if (
        value?.protocol !== process.argv[2] ||
        !Number.isSafeInteger(value?.pid) || value.pid < 1 ||
        typeof value?.instanceToken !== "string" ||
        value?.nodePath !== process.argv[3] ||
        value?.apiMain !== process.argv[4] ||
        value?.port !== Number(process.argv[5]) ||
        value?.processTitle !== `${process.argv[6]}${value.instanceToken}`
      ) process.exit(1);
      process.stdout.write(`${value.pid}|${value.instanceToken}|${value.processTitle}`);
    } catch { process.exit(1); }
  ' "$PID_FILE" "$PID_PROTOCOL" "$NODE" "$API_MAIN" "$PORT" "$PROCESS_TITLE_PREFIX" 2>/dev/null || true)"
  case "$ownership" in
    <->'|'*'|'*) ;;
    *) blocked "PID 所有权记录无效或不属于当前启动器" "拒绝根据模糊命令行停止进程" ;;
  esac
  pid="${ownership%%|*}"
  token="${${ownership#*|}%%|*}"
  process_title="${ownership##*|}"
  [ "$pid" = "$RUNNING_PID" ] || blocked "PID 记录与 127.0.0.1:$PORT 的精确监听者不匹配" "拒绝停止可能无关的进程"
  [ -n "$STATUS_TOKEN" ] && [ "$token" = "$STATUS_TOKEN" ] || blocked "PID 记录与 API 声明的实例 token 不匹配" "该进程不能证明由本启动器拥有"
  process_title_matches "$pid" "$process_title" || blocked "PID $pid 的精确进程标题不属于当前 Continuum 实例" "拒绝使用子串或本地化命令行停止进程"
  process_executable_matches "$pid" || blocked "PID $pid 的可执行文件不是当前 Node 实例" "拒绝停止可能伪造标题的进程"

  # Re-probe immediately before the signal to narrow the PID/port reuse race.
  STATUS_BODY="$(probe_status)"
  second_parsed="$(print -rn -- "$STATUS_BODY" | parse_status 2>/dev/null || true)"
  second_pid="$(loopback_listener_pid)"
  [ "$second_pid" = "$pid" ] && [ "${second_parsed#*|}" = "$token" ] || blocked "Continuum 所有权在停止前发生了变化" "拒绝向可能已复用的 PID 发送信号"

  /bin/kill -TERM "$pid" 2>/dev/null || blocked "无法向已验证的 Continuum PID $pid 发送 TERM" "请检查进程状态和日志"
  for i in {1..40}; do
    if ! /bin/kill -0 "$pid" 2>/dev/null; then
      /bin/rm -f -- "$PID_FILE"
      show_dialog "Continuum 已停止。"
      return 0
    fi
    /bin/sleep 0.25
  done
  blocked "Continuum 未在 10 秒内停止（PID $pid）" "查看日志: $LOG_FILE"
}

[ -d "$REPO_ROOT" ] || blocked "Continuum 仓库不在预期位置: $REPO_ROOT" "仓库移动后需要重新运行 corepack pnpm desktop:build 重建启动器"
NODE="$(find_node)" || blocked "未找到 Node 24 或更高版本" "安装 Node 24+ 后重试；启动器依次查找 ~/.local/bin、Homebrew、/usr/local 和 PATH"
[ -f "$IDENTITY_FILE" ] || blocked "缺少身份记录 data/live/live-identity.json" "该文件登记非秘密 live 身份与路径；请从已验证备份恢复"
[ -f "$API_MAIN" ] || blocked "API 尚未构建：apps/api/dist 缺失" "在仓库运行 corepack pnpm check 或 corepack pnpm build 后重试"

DB_PATH="$(identity_field "$NODE" databasePath)"
ANCHOR_PATH="$(identity_field "$NODE" journalAnchorPath)"
OPERATOR_ID="$(identity_field "$NODE" operatorUserId)"
WORKSPACE_ID="$(identity_field "$NODE" liveWorkspaceId)"
MIND_ID="$(identity_field "$NODE" mindId)"
CONFIGURED_PORT="$(identity_field "$NODE" apiPort)"
if [ -n "$CONFIGURED_PORT" ]; then
  [[ "$CONFIGURED_PORT" = <-> ]] || blocked "身份记录的 apiPort 不是整数" "修正 data/live/live-identity.json 后重试"
  PORT="$CONFIGURED_PORT"
fi

[ -n "$DB_PATH" ] || blocked "身份记录缺少 databasePath" "补全 data/live/live-identity.json 后重试"
[ -n "$ANCHOR_PATH" ] || blocked "身份记录缺少 journalAnchorPath" "补全 data/live/live-identity.json 后重试"
[ -n "$OPERATOR_ID" ] || blocked "身份记录缺少 operatorUserId" "补全 data/live/live-identity.json 后重试"
[ -n "$WORKSPACE_ID" ] || blocked "身份记录缺少 liveWorkspaceId" "补全 data/live/live-identity.json 后重试"
[ "$PORT" -ge 1 ] 2>/dev/null && [ "$PORT" -le 65535 ] 2>/dev/null || blocked "身份记录的 apiPort 必须是 1 到 65535 的整数" "修正 data/live/live-identity.json 后重试"
[[ "$READY_ATTEMPTS" = <-> ]] && [ "$READY_ATTEMPTS" -ge 1 ] && [ "$READY_ATTEMPTS" -le 40 ] || blocked "CONTINUUM_LAUNCHER_READY_ATTEMPTS 必须是 1 到 40 的整数" "生产默认为 40 次、每次 0.5 秒，总超时不超过 20 秒"
[ -f "$DB_PATH" ] || blocked "权威数据库不存在: $DB_PATH" "从 BACKUP_MANIFEST.md 登记的已验证备份成对恢复数据库与 Anchor"
[ -f "$ANCHOR_PATH" ] || blocked "Journal Anchor 不存在: $ANCHOR_PATH" "从 BACKUP_MANIFEST.md 登记的已验证备份成对恢复数据库与 Anchor"

refresh_status

if [ "$DRY_RUN" = "1" ]; then
  "$NODE" -e 'const [node,repoRoot,apiMain,port,databasePath,journalAnchorPath,operatorUserId,workspaceId,mindId,running,logFile]=process.argv.slice(1);console.log(JSON.stringify({outcome:"dry_run_plan",node,repoRoot,apiMain,port:Number(port),databasePath,journalAnchorPath,operatorUserId,workspaceId,mindId:mindId===""?null:mindId,serverAlreadyRunning:running==="1",plannedAction:running==="1"?"open_existing":"start_then_open",logFile},null,2))' \
    "$NODE" "$REPO_ROOT" "$API_MAIN" "$PORT" "$DB_PATH" "$ANCHOR_PATH" "$OPERATOR_ID" "$WORKSPACE_ID" "$MIND_ID" "$RUNNING" "$LOG_FILE"
  exit 0
fi

if [ "$RUNNING" = "1" ]; then
  case "${CONTINUUM_LAUNCHER_ACTION:-}" in
    open) open_ui; exit 0 ;;
    stop) stop_server; exit 0 ;;
  esac
  if [ "$NO_DIALOG" = "1" ]; then
    open_ui
    exit 0
  fi
  [ "$FORBID_GUI" != "1" ] || gui_attempt_blocked "osascript"
  CHOICE="$(/usr/bin/osascript <<'APPLESCRIPT' 2>/dev/null
try
  set r to display dialog "Continuum 正在运行。" with title "Continuum" buttons {"停止服务", "取消", "打开界面"} default button "打开界面" cancel button "取消" with icon note
  return button returned of r
on error
  return "取消"
end try
APPLESCRIPT
)"
  case "$CHOICE" in
    "打开界面") open_ui ;;
    "停止服务") stop_server ;;
    *) : ;;
  esac
  exit 0
fi

if [ -n "$STATUS_BODY" ]; then
  blocked "127.0.0.1:$PORT 已被其他程序占用" "修改 data/live/live-identity.json 的 apiPort，或先停止占用该端口的程序"
fi

/bin/mkdir -p "$LOG_DIR" "$RUN_DIR"
[ ! -e "$PID_FILE" ] || blocked "启动器 PID 所有权记录已存在，但端口没有可验证的 Continuum 服务" "请确认旧实例状态；启动器不会覆盖无法归属的 PID 记录"
umask 077
INSTANCE_TOKEN="$(/usr/bin/uuidgen 2>/dev/null | /usr/bin/tr '[:upper:]' '[:lower:]')"
"$NODE" -e 'if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(process.argv[1])) process.exit(1)' "$INSTANCE_TOKEN" 2>/dev/null || blocked "无法生成桌面实例 UUID token" "检查 /usr/bin/uuidgen 后重试"
PROCESS_TITLE="$PROCESS_TITLE_PREFIX$INSTANCE_TOKEN"

cleanup_started_child() {
  typeset i
  if [ -n "$API_PID" ]; then
    if /bin/kill -0 "$API_PID" 2>/dev/null; then
      /bin/kill -TERM "$API_PID" 2>/dev/null || true
      for i in {1..40}; do
        /bin/kill -0 "$API_PID" 2>/dev/null || break
        /bin/sleep 0.25
      done
      if /bin/kill -0 "$API_PID" 2>/dev/null; then
        /bin/kill -KILL "$API_PID" 2>/dev/null || true
      fi
    fi
    # This PID is the exact child returned by `$!`; wait reaps that child and
    # prevents a zombie/PID reuse window before the ownership file is removed.
    wait "$API_PID" 2>/dev/null || true
  fi
  /bin/rm -f -- "$PID_FILE"
}

startup_interrupted() {
  trap - HUP INT TERM
  cleanup_started_child
  exit 130
}

typeset -a env_args
env_args=(
  "HOME=$HOME"
  "PATH=/usr/bin:/bin:/usr/sbin:/sbin"
  "TMPDIR=${TMPDIR:-/tmp}"
  "LANG=${LANG:-en_US.UTF-8}"
  "CONTINUUM_DB_PATH=$DB_PATH"
  "CONTINUUM_JOURNAL_ANCHOR_PATH=$ANCHOR_PATH"
  "CONTINUUM_OPERATOR_USER_ID=$OPERATOR_ID"
  "CONTINUUM_WORKSPACE_ID=$WORKSPACE_ID"
  "CONTINUUM_API_PORT=$PORT"
  "CONTINUUM_DESKTOP_INSTANCE_TOKEN=$INSTANCE_TOKEN"
)
[ -n "$MIND_ID" ] && env_args+=("CONTINUUM_MIND_ID=$MIND_ID")
PAID_ATTEMPT_CAP="${CONTINUUM_MINDS_PAID_ATTEMPT_CAP:-}"
case "$PAID_ATTEMPT_CAP" in
  "")
    ;;
  [0-8])
    env_args+=("CONTINUUM_MINDS_PAID_ATTEMPT_CAP=$PAID_ATTEMPT_CAP")
    ;;
  *)
    blocked       "CONTINUUM_MINDS_PAID_ATTEMPT_CAP 必须是 0 到 8 的单个整数"       "清除无效的本地 rollout 配置后重试"
    ;;
esac
print -r -- "[$(/bin/date '+%Y-%m-%d %H:%M:%S')] launcher starting API on 127.0.0.1:$PORT" >> "$LOG_FILE"
/usr/bin/nohup /usr/bin/env -i "${env_args[@]}" "$NODE" "--title=$PROCESS_TITLE" "$API_MAIN" >> "$LOG_FILE" 2>&1 &
API_PID="$!"
trap startup_interrupted HUP INT TERM
PID_FILE_TMP="$PID_FILE.tmp.$$"
if ! "$NODE" -e '
  const value = {
    protocol: process.argv[1],
    pid: Number(process.argv[2]),
    instanceToken: process.argv[3],
    nodePath: process.argv[4],
    apiMain: process.argv[5],
    port: Number(process.argv[6]),
    processTitle: process.argv[7],
  };
  process.stdout.write(`${JSON.stringify(value)}\n`);
' "$PID_PROTOCOL" "$API_PID" "$INSTANCE_TOKEN" "$NODE" "$API_MAIN" "$PORT" "$PROCESS_TITLE" > "$PID_FILE_TMP"; then
  /bin/rm -f -- "$PID_FILE_TMP"
  cleanup_started_child
  blocked "无法写入启动器 PID 所有权记录" "已停止刚创建的子进程；请检查 $RUN_DIR 权限"
fi
/bin/chmod 600 "$PID_FILE_TMP" 2>/dev/null || {
  /bin/rm -f -- "$PID_FILE_TMP"
  cleanup_started_child
  blocked "无法限制 PID 所有权记录的权限" "已停止刚创建的子进程"
}
/bin/mv -f -- "$PID_FILE_TMP" "$PID_FILE" || {
  /bin/rm -f -- "$PID_FILE_TMP"
  cleanup_started_child
  blocked "无法原子安装 PID 所有权记录" "已停止刚创建的子进程"
}

for (( i = 1; i <= READY_ATTEMPTS; i += 1 )); do
  /bin/sleep 0.5
  refresh_status
  if [ "$RUNNING" = "1" ]; then
    if [ "$RUNNING_PID" != "$API_PID" ] || [ "$STATUS_TOKEN" != "$INSTANCE_TOKEN" ]; then
      cleanup_started_child
      blocked "127.0.0.1:$PORT 的结构化状态不属于本次启动的子进程" "已停止本次子进程；拒绝接受 PID 或实例 token 不匹配的服务"
    fi
    if ! process_title_matches "$API_PID" "$PROCESS_TITLE"; then
      cleanup_started_child
      blocked "启动子进程的精确命令所有权不匹配" "已停止该子进程，不会根据命令子串接受服务"
    fi
    if ! process_executable_matches "$API_PID"; then
      cleanup_started_child
      blocked "启动子进程的 Node 可执行文件所有权不匹配" "已停止该子进程，拒绝接受伪造标题的进程"
    fi
    trap - HUP INT TERM
    open_ui
    exit 0
  fi
  if ! /bin/kill -0 "$API_PID" 2>/dev/null; then
    cleanup_started_child
    blocked "Continuum API 启动进程已退出" "已 wait 精确子 PID 并移除 PID 记录；查看日志末尾的 not_configured 或 failed_to_start 原因: $LOG_FILE"
  fi
done
cleanup_started_child
blocked "Continuum API 未能在 20 秒内就绪" "已 TERM、wait 精确子 PID 并移除 PID 记录；查看日志: $LOG_FILE"

#!/bin/zsh
# Continuum desktop launcher.
#
# Source of truth: `apps/desktop/launcher-template.zsh`. It becomes
# `Continuum.app/Contents/MacOS/Continuum` when `scripts/build-desktop-app.ts`
# substitutes the project-root placeholder (the REPO_ROOT value below) with
# the canonical repository path.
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
# without a dialog (headless verification and scripted stops).
set -u

REPO_ROOT="__CONTINUUM_PROJECT_ROOT__"
IDENTITY_FILE="$REPO_ROOT/data/live/live-identity.json"
API_MAIN="$REPO_ROOT/apps/api/dist/src/main.js"
LOG_DIR="$HOME/Library/Logs/Continuum"
LOG_FILE="$LOG_DIR/api.log"
RUN_DIR="$HOME/Library/Application Support/Continuum"
PID_FILE="$RUN_DIR/api.pid"
DRY_RUN="${CONTINUUM_LAUNCHER_DRY_RUN:-0}"
NO_DIALOG="${CONTINUUM_LAUNCHER_NO_DIALOG:-$DRY_RUN}"
API_MARKER="Cognition-spending entry points are CLI-only"
VERIFIED_MARKER='"authorityIntegrity": "verified"'
PORT=8787
VERIFIED=0

show_dialog() {
  [ "$NO_DIALOG" = "1" ] && { print -ru2 -- "$1"; return 0 }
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

probe_status() { /usr/bin/curl -s --max-time 2 "http://127.0.0.1:$PORT/api/status" 2>/dev/null || true }

open_ui() {
  if [ "$VERIFIED" != "1" ]; then
    show_dialog "警告：Store 完整性状态不是 verified。请先在界面查看原因；完整性未恢复前不要写入权威数据。"
  fi
  if [ "${CONTINUUM_LAUNCHER_NO_OPEN:-0}" = "1" ]; then
    print -r -- "{\"outcome\":\"would_open\",\"url\":\"http://127.0.0.1:$PORT/\",\"integrityVerified\":$VERIFIED}"
    return 0
  fi
  /usr/bin/open "http://127.0.0.1:$PORT/"
}

stop_server() {
  typeset pid command_line i
  pid="$(/usr/sbin/lsof -ti tcp:"$PORT" -sTCP:LISTEN 2>/dev/null | head -1)"
  [ -n "$pid" ] || blocked "没有找到监听 127.0.0.1:$PORT 的进程" "Continuum 服务可能已经停止"
  command_line="$(ps -o command= -p "$pid" 2>/dev/null)"
  case "$command_line" in
    *"apps/api/dist/src/main.js"*) ;;
    *) blocked "端口 $PORT 上的进程不是 Continuum API，拒绝停止" "请手动确认该进程后再处理" ;;
  esac
  kill -TERM "$pid" 2>/dev/null
  for i in {1..20}; do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$PID_FILE"
      show_dialog "Continuum 已停止。"
      return 0
    fi
    sleep 0.5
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
[[ "$CONFIGURED_PORT" = <-> ]] && PORT="$CONFIGURED_PORT"

[ -n "$DB_PATH" ] || blocked "身份记录缺少 databasePath" "补全 data/live/live-identity.json 后重试"
[ -n "$ANCHOR_PATH" ] || blocked "身份记录缺少 journalAnchorPath" "补全 data/live/live-identity.json 后重试"
[ -n "$OPERATOR_ID" ] || blocked "身份记录缺少 operatorUserId" "补全 data/live/live-identity.json 后重试"
[ -n "$WORKSPACE_ID" ] || blocked "身份记录缺少 liveWorkspaceId" "补全 data/live/live-identity.json 后重试"
[ -f "$DB_PATH" ] || blocked "权威数据库不存在: $DB_PATH" "从 BACKUP_MANIFEST.md 登记的已验证备份成对恢复数据库与 Anchor"
[ -f "$ANCHOR_PATH" ] || blocked "Journal Anchor 不存在: $ANCHOR_PATH" "从 BACKUP_MANIFEST.md 登记的已验证备份成对恢复数据库与 Anchor"

STATUS_BODY="$(probe_status)"
RUNNING=0
case "$STATUS_BODY" in *"$API_MARKER"*) RUNNING=1 ;; esac
case "$STATUS_BODY" in *"$VERIFIED_MARKER"*) VERIFIED=1 ;; esac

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

mkdir -p "$LOG_DIR" "$RUN_DIR"
typeset -a env_args
env_args=(
  "CONTINUUM_DB_PATH=$DB_PATH"
  "CONTINUUM_JOURNAL_ANCHOR_PATH=$ANCHOR_PATH"
  "CONTINUUM_OPERATOR_USER_ID=$OPERATOR_ID"
  "CONTINUUM_WORKSPACE_ID=$WORKSPACE_ID"
  "CONTINUUM_API_PORT=$PORT"
)
[ -n "$MIND_ID" ] && env_args+=("CONTINUUM_MIND_ID=$MIND_ID")
print -r -- "[$(date '+%Y-%m-%d %H:%M:%S')] launcher starting API on 127.0.0.1:$PORT" >> "$LOG_FILE"
nohup /usr/bin/env "${env_args[@]}" "$NODE" "$API_MAIN" >> "$LOG_FILE" 2>&1 &
API_PID="$!"
print -r -- "$API_PID" > "$PID_FILE"

for i in {1..40}; do
  sleep 0.5
  STATUS_BODY="$(probe_status)"
  case "$STATUS_BODY" in
    *"$API_MARKER"*)
      case "$STATUS_BODY" in
        *"$VERIFIED_MARKER"*) VERIFIED=1 ;;
        *) VERIFIED=0 ;;
      esac
      open_ui
      exit 0
      ;;
  esac
  if ! kill -0 "$API_PID" 2>/dev/null; then
    blocked "Continuum API 启动进程已退出" "查看日志末尾的 not_configured 或 failed_to_start 原因: $LOG_FILE"
  fi
done
blocked "Continuum API 未能在 20 秒内就绪" "查看日志: $LOG_FILE"

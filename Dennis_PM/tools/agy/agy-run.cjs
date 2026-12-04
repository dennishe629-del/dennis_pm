#!/usr/bin/env node
// Claude 把活派给反重力（Antigravity 命令行 agy）的调用脚本。说明见同目录 README.md，派活规则见技能 agy-delegate。
//
//   派活：node d:/code/Dennis_PM/tools/agy/agy-run.cjs --task <任务卡.md> --scope "<路径;路径>" [--kind dev|review|quick|hard]
//         [--model <模型>] [--timeout <秒>] [--continue <conversation_id>] [--no-backup]
//   看额度：node d:/code/Dennis_PM/tools/agy/agy-run.cjs --usage
//   撤回：node d:/code/Dennis_PM/tools/agy/agy-run.cjs --restore <运行目录>
//
// 安全做法：
//   - 设环境变量 AGY_WRITE_SCOPE，守卫 .claude/hooks/antigravity-guard.cjs 据此只放行白名单工具、拒绝范围外改动和一切命令
//   - 后台模式本身也会自动拒绝命令（agy 无法弹窗询问）；不用 --dangerously-skip-permissions
//   - 开工前把范围内的现有文件备份到运行目录（反重力写不到那里），--restore 可以恢复被改的文件、删掉它新建的文件

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFileSync } = require('child_process');

const ROOT = 'D:\\code';
const AGY = path.join(os.homedir(), '.gemini', 'bin', 'agy.exe');
const RUNS = path.join(ROOT, 'tmp', 'agy', 'runs');
const LOG = path.join(ROOT, 'tmp', 'agy', 'log.jsonl');

// 任务类型 → 默认模型。Neon 是反重力的默认主力；Hydrogen 是快档；Carbon 最强但慢。
const KIND_MODEL = {
  dev: 'gemini-4-neon-high',
  review: 'gemini-4-neon-high',
  quick: 'gemini-4-hydrogen-medium',
  hard: 'gemini-4-carbon-high',
};
const FALLBACK = { gemini: 'claude-sonnet-5-5-high', claude: 'gemini-4-neon-high' };
const LOW_QUOTA = 10; // 剩余百分比低于它就换额度池
const BACKUP_LIMIT = 30 * 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'vendor']);
// 不允许放进可改范围的位置：它们本身、它们下面、它们的上级目录都不行
const PROTECTED = ['d:/code/.dbprobe', 'd:/code/.claude', 'd:/code/.agents', 'd:/code/.cursor', 'd:/code/.git', 'd:/code/.github',
  'd:/code/agents.md', 'd:/code/claude.md', 'd:/code/dennis_pm/.agent', 'd:/code/dennis_pm/agent.md'];
const TOO_BIG = new Set(['d:/code/dennis_pm', 'd:/code/tmp', 'd:/code/tmp/agy']);
const SECRET_NAME = /^(mcp_config\.json|\.env(\..+)?)$/i;
// \\?\ 前缀；驱动器相对路径（D:foo）；某一段以点或空格结尾（单独的 . 和 .. 不算）。和守卫里的同名规则保持一致
const ODD_PATH = /^(\\\\|\/\/)[?.][\\/]|^[a-zA-Z]:(?![\\/])|(^|[\\/])(?!\.{1,2}(?:[\\/]|$))[^\\/]*[. ](?=[\\/]|$)/;
// 路径参数名，和守卫 antigravity-guard.cjs 里的 PATH_KEYS 保持一致
const PATH_KEYS = new Set(['path', 'targetfile', 'target_file', 'absolutepath', 'absolute_path', 'filepath', 'file_path', 'file',
  'notebook_path', 'notebookpath', 'targetpath', 'searchpath', 'directorypath', 'searchdirectory']);
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'sed_file', 'notebook_edit']);

const norm = p => path.resolve(ROOT, String(p).replace(/\//g, '\\')).replace(/\\/g, '/').toLowerCase();
const rel = p => path.relative(ROOT, p).replace(/\\/g, '/');
const out = o => { console.log(JSON.stringify(o, null, 2)); };
const die = (msg, code = 2) => { out({ status: 'ERROR', message: msg }); process.exit(code); };

// 真实路径：解析符号链接 / 目录联接 / 8.3 短名；路径还不存在时取最近一个已存在的上级目录
function realOf(p) {
  const parts = [];
  let cur = path.resolve(p);
  for (;;) {
    try { return norm(path.join(fs.realpathSync.native(cur), ...parts)); }
    catch (e) { const up = path.dirname(cur); if (up === cur) return norm(p); parts.unshift(path.basename(cur)); cur = up; }
  }
}

function badScope(raw, abs) {
  if (ODD_PATH.test(raw)) return '路径写法异常';
  for (const n of [norm(abs), realOf(abs)]) {
    if (!n.startsWith('d:/code/') || n.split('/').length < 3) return '必须是 d:/code 下的具体目录或文件';
    if (TOO_BIG.has(n)) return '范围过大';
    if (/\/\.git(\/|$)/.test(n) || SECRET_NAME.test(n.split('/').pop())) return '不能是 .git 或凭据文件';
    if (PROTECTED.some(x => n === x || n.startsWith(x + '/') || x.startsWith(n + '/'))) return '包含守卫、规则或凭据所在位置';
  }
  return null;
}

function parseArgs(argv) {
  const a = { kind: 'dev', timeout: 540, backup: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => argv[++i];
    if (k === '--task') a.task = v();
    else if (k === '--scope') a.scope = v();
    else if (k === '--kind') a.kind = v();
    else if (k === '--model') a.model = v();
    else if (k === '--timeout') a.timeout = Number(v());
    else if (k === '--continue') a.cont = v();
    else if (k === '--no-backup') a.backup = false;
    else if (k === '--usage') a.usage = true;
    else if (k === '--restore') a.restore = v();
    else die(`不认识的参数 ${k}`);
  }
  return a;
}

function usage() {
  let txt = '';
  try { txt = execFileSync(AGY, ['usage'], { encoding: 'utf8', timeout: 90000 }); } catch (e) { return null; }
  const pools = { gemini: 100, claude: 100 }, lines = [];
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^(.+?)\t(.+?)\t(\d+)%\t(.*)$/);
    if (!m) continue;
    const pool = /gemini/i.test(m[1]) ? 'gemini' : 'claude';
    pools[pool] = Math.min(pools[pool], Number(m[3]));
    lines.push({ pool: m[1], window: m[2], remaining: `${m[3]}%`, reset: m[4] });
  }
  return { pools, lines };
}

const poolOf = model => (/^gemini/.test(model) ? 'gemini' : 'claude');

// 不跟随符号链接（可改范围本身是链接时除外，它的真实路径已经在 badScope 里检查过），不备份凭据文件
function walk(p, acc, top = true) {
  let st; try { st = top ? fs.statSync(p) : fs.lstatSync(p); } catch (e) { return; }
  if (st.isSymbolicLink()) return;
  if (st.isFile()) { if (!SECRET_NAME.test(path.basename(p))) acc.push({ p, size: st.size }); return; }
  if (!st.isDirectory()) return;
  for (const n of fs.readdirSync(p)) if (!SKIP_DIRS.has(n)) walk(path.join(p, n), acc, false);
}

function backup(scopes, dir) {
  const files = [];
  for (const s of scopes) walk(s, files);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > BACKUP_LIMIT) return { skipped: `范围内文件共 ${(total / 1048576).toFixed(1)}MB，超过 30MB，没有备份，撤回只能靠 git` };
  const map = {};
  files.forEach((f, i) => {
    const dst = path.join(dir, 'backup', String(i));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(f.p, dst);
    map[norm(f.p)] = String(i);
  });
  fs.writeFileSync(path.join(dir, 'backup.json'), JSON.stringify(map, null, 1));
  return { files: files.length };
}

// 多轮返工（--continue）时每轮各有备份，要撤回到最初状态就从最新一轮往回逐次撤回
function restore(dir) {
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'));
  const mapFile = path.join(dir, 'backup.json');
  if (!fs.existsSync(mapFile)) die('这次派活没有备份（范围太大或用了 --no-backup），只能用 git 撤回');
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  const done = [];
  for (const f of r.changed_files_abs || []) {
    const k = norm(f);
    if (map[k] !== undefined) {
      if (!/^\d+$/.test(map[k])) { done.push(`跳过 ${rel(f)}：备份记录异常`); continue; }
      fs.copyFileSync(path.join(dir, 'backup', map[k]), f);
      done.push(`恢复 ${rel(f)}`);
    } else if (fs.existsSync(f)) {
      const segs = k.split('/');
      if (segs.some(x => SKIP_DIRS.has(x)) || SECRET_NAME.test(segs[segs.length - 1]) || k.startsWith(norm(dir) + '/'))
        done.push(`没动 ${rel(f)}：它所在位置不做备份，可能原来就存在，请用 git 核对`);
      else { fs.unlinkSync(f); done.push(`删除新建的 ${rel(f)}`); }
    }
  }
  out({ status: 'RESTORED', actions: done });
}

function header(scopes, outDir) {
  return [
    '# 派活说明（由 Claude 生成，先读完再动手）',
    '',
    '你是 Claude 派来干活的执行者。框架和业务规则已经由 Claude 定好，你按下面的任务卡把活做完。',
    '',
    '规则：',
    `1. 只能改这些路径（目录含其下所有文件）：${scopes.map(rel).join('；')}。另外可以在 ${rel(outDir)}/ 下写报告。改别处会被拦截。`,
    '2. 不执行任何命令（会被拦截）。需要跑的测试、检查命令写进最终回复，由 Claude 执行。',
    '3. 只用读文件、列目录、搜索和改文件这几类工具，其他工具会被拦截。被拦截时不要换方法绕过，在回复里说明。不读凭据文件，不连数据库。',
    '4. 任务卡没写清楚的业务规则不要自己猜，按最保守的做法处理并在回复里列出来。',
    '5. 遵守 d:/code/AGENTS.md 的规则，写 Demo 和文档时遵守 Dennis_PM/.agent/rules/review-standards.md。',
    '6. 最终回复用中文，按这个格式：',
    '   - 改动：每个文件一行，写改了什么',
    '   - 没做完或不确定的：逐条列出（没有就写"无"）',
    '   - 建议 Claude 验收时执行的命令或检查点',
    '   - 审查类任务：按严重程度列问题，每条写文件和行号、问题、建议改法',
    '',
    '---',
    '',
  ].join('\n');
}

// 工具参数里的路径转成绝对路径；兼容 /d/code/... 这种 MSYS 写法
const toAbs = fp => path.resolve(ROOT, String(fp).replace(/^\/([a-zA-Z])\//, '$1:/').replace(/\//g, '\\'));

function summarize(lines) {
  const changed = new Map(), denied = []; // 按小写路径去重
  let result = null;
  for (const l of lines) {
    let j; try { j = JSON.parse(l); } catch (e) { continue; }
    if (j.event === 'result') result = j.result;
    const s = j.step_update;
    if (!s || s.step_type !== 'tool' || !s.tool_info) continue;
    const p = s.tool_info.parameters || {};
    const paths = Object.keys(p).filter(k => PATH_KEYS.has(k.toLowerCase()) && typeof p[k] === 'string').map(k => p[k]);
    if (s.state && !['ACTIVE', 'DONE'].includes(s.state)) {
      const err = s.tool_info.error || {};
      denied.push({ tool: s.tool_name, path: paths[0], state: s.state, reason: String(err.message || s.tool_info.output || '').slice(0, 300) });
      continue;
    }
    if (s.state === 'DONE' && WRITE_TOOLS.has(s.tool_name)) for (const fp of paths) { const a = toAbs(fp); changed.set(norm(a), a); }
  }
  return { result, changed: [...changed.values()], denied };
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(AGY)) die(`找不到 ${AGY}，反重力命令行没装或位置变了`);
  if (a.usage) { const u = usage(); return u ? out(u) : die('查额度失败（网络或登录问题）'); }
  if (a.restore) return restore(path.resolve(ROOT, a.restore));

  if (!a.task || !fs.existsSync(a.task)) die('要给 --task 任务卡文件');
  if (!a.scope) die('要给 --scope 可改范围（只读任务给一个专用输出目录，例如 tmp/agy/out/<主题>）');
  if (!KIND_MODEL[a.kind] && !a.model) die(`--kind 只能是 ${Object.keys(KIND_MODEL).join('/')}`);

  const raws = a.scope.split(';').map(s => s.trim()).filter(Boolean);
  if (!raws.length) die('--scope 是空的');
  const scopes = raws.map(s => path.resolve(ROOT, s.replace(/\//g, '\\')));
  scopes.forEach((s, i) => { const why = badScope(raws[i], s); if (why) die(`可改范围 ${raws[i]} 不行：${why}`); });

  // 选模型：额度低就换池
  let model = a.model || KIND_MODEL[a.kind], note = '';
  const u = usage();
  if (u) {
    const pool = poolOf(model);
    if (u.pools[pool] < LOW_QUOTA) {
      const alt = FALLBACK[pool];
      if (u.pools[poolOf(alt)] < LOW_QUOTA) { out({ status: 'NO_QUOTA', pools: u.pools, message: '反重力两个额度池都不足，这件事由 Claude 自己做' }); process.exit(3); }
      note = `${pool} 额度剩 ${u.pools[pool]}%，改用 ${alt}`;
      model = alt;
    }
  } else note = '查额度失败，按默认模型执行';

  const stamp = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const runDir = path.join(RUNS, `${stamp}-${a.kind}-${Math.random().toString(36).slice(2, 6)}`);
  const outDir = path.join(runDir, 'out'); // 反重力只能写这里，备份和记录它碰不到
  fs.mkdirSync(outDir, { recursive: true });
  const card = fs.readFileSync(a.task, 'utf8');
  const taskFile = path.join(runDir, 'task.md');
  fs.writeFileSync(taskFile, header(scopes, outDir) + card);
  const bk = a.backup ? backup(scopes, runDir) : { skipped: '用了 --no-backup' };

  const args = ['-p', `先用读文件工具完整读取任务卡 ${taskFile}，然后严格按里面的说明完成任务。`,
    '--model', model, '--mode', 'accept-edits', '--output-format', 'stream-json', '--print-timeout', `${a.timeout}s`];
  if (a.cont) args.push('--conversation', a.cont);
  const env = { ...process.env, AGY_WRITE_SCOPE: [...scopes, outDir].join(';') };

  const t0 = Date.now();
  const lines = await new Promise(resolve => {
    const child = spawn(AGY, args, { cwd: ROOT, env, windowsHide: true });
    let buf = '', err = '';
    const all = [];
    child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { all.push(buf.slice(0, i)); buf = buf.slice(i + 1); } });
    child.stderr.on('data', d => { err += d; });
    const killer = setTimeout(() => child.kill(), (a.timeout + 60) * 1000);
    child.on('close', () => {
      clearTimeout(killer);
      if (buf.trim()) all.push(buf);
      fs.writeFileSync(path.join(runDir, 'stream.jsonl'), all.join('\n'));
      fs.writeFileSync(path.join(runDir, 'stderr.txt'), err);
      all.stderr = err;
      resolve(all);
    });
  });

  const s = summarize(lines);
  const r = s.result || {};
  const deniedActions = (r.denied_actions || []).map(d => d.action);
  const status = !s.result ? 'FAILED' : r.status || 'UNKNOWN';
  const allowed = scopes.concat(outDir).map(norm);
  const outsideScope = s.changed.filter(f => !allowed.some(sc => norm(f) === sc || norm(f).startsWith(sc + '/')));
  const res = {
    status,
    model, note: note || undefined,
    conversation_id: r.conversation_id,
    run_dir: rel(runDir),
    seconds: Math.round((Date.now() - t0) / 1000),
    tokens: r.usage ? r.usage.total_tokens : undefined,
    changed_files: s.changed.map(rel),
    outside_scope: outsideScope.length ? outsideScope.map(rel) : undefined,
    blocked: s.denied.length || deniedActions.length ? { steps: s.denied, actions: deniedActions } : undefined,
    backup: bk,
    stderr: !s.result ? String(lines.stderr || '').slice(-1500) : undefined,
    response: r.response,
  };
  fs.writeFileSync(path.join(runDir, 'result.json'), JSON.stringify({ ...res, changed_files_abs: s.changed }, null, 2));
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, JSON.stringify({ at: stamp, kind: a.kind, model, status, seconds: res.seconds, tokens: res.tokens,
    files: s.changed.length, task: path.basename(a.task), run_dir: res.run_dir }) + '\n');

  if (res.response && res.response.length > 8000) res.response = res.response.slice(0, 8000) + `\n……（已截断，全文见 ${res.run_dir}/result.json）`;
  out(res);
  process.exit(status === 'SUCCESS' ? 0 : 1);
}

main().catch(e => die(String(e && e.stack || e)));

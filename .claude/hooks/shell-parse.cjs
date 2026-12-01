// 简化的 shell 命令解析，供 bash-guard.cjs 和 role-guard.cjs 共用。
// 目标是"看懂常见写法"，不是完整的 shell 语法。看不懂的结构按原样交给调用方。

const path = require('path');

const toWin = p => String(p).replace(/^\/([a-zA-Z])\//, '$1:/').replace(/^~(?=\/|$)/, (process.env.USERPROFILE || '~').replace(/\\/g, '/'));
const norm = p => String(p).replace(/\\/g, '/').toLowerCase();
const resolveFrom = (dir, p) => path.resolve(dir || '.', toWin(p));
const baseName = t => norm(t).split('/').pop().replace(/\.(exe|cmd|bat|ps1)$/, '');

// 去掉 heredoc 的正文（<<EOF 到单独一行的 EOF 之间）。正文是喂给命令的数据，不是命令，
// 不去掉的话正文里的 > 、>= 会被当成重定向，正文里的词会被当成命令。
function stripHeredocs(cmd) {
  const lines = cmd.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const m = lines[i].match(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/);
    if (m) { let j = i + 1; while (j < lines.length && lines[j].trim() !== m[2]) j++; i = j; }
  }
  return out.join('\n');
}

// 按 && || ; | & 换行 切段，引号内不切
function splitSegments(cmd) {
  cmd = stripHeredocs(cmd);
  const out = []; let cur = '', q = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) { cur += c; if (c === '\\' && q === '"') { cur += cmd[++i] || ''; } else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '\\') { cur += c + (cmd[++i] || ''); continue; }
    if (c === '\n' || c === ';') { out.push(cur); cur = ''; continue; }
    if (c === '&' || c === '|') {
      // 2>&1、>&2、&> 是重定向，不是分隔符
      if (c === '&' && (cmd[i - 1] === '>' || cmd[i + 1] === '>')) { cur += c; continue; }
      if (cmd[i + 1] === c) i++;
      out.push(cur); cur = ''; continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

// 切词并去掉引号；重定向符号单独成词
function tokenize(seg) {
  const out = []; let cur = '', q = null, has = false;
  const push = () => { if (has) out.push(cur); cur = ''; has = false; };
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q) { if (c === '\\' && q === '"' && i + 1 < seg.length) { cur += seg[++i]; } else if (c === q) q = null; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; has = true; continue; }
    if (c === '\\' && i + 1 < seg.length) { cur += seg[++i]; has = true; continue; }
    if (/\s/.test(c)) { push(); continue; }
    if (c === '>' || c === '<') {
      // 把前面的文件描述符数字（如 2>）并进来
      let fd = ''; if (has && /^\d+$/.test(cur)) { fd = cur; cur = ''; has = false; } else push();
      let op = fd + c;
      while ('><&'.includes(seg[i + 1] || ' ') && op.length < 4) op += seg[++i];
      out.push(op); continue;
    }
    cur += c; has = true;
  }
  push();
  return out;
}

const WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'time', 'nohup', 'winpty', 'call', 'start', 'builtin', 'nice']);
// 去掉开头的环境变量赋值和 sudo/env 这类包装词，返回真正的命令词列表
function stripPrefix(tokens) {
  let t = tokens.slice();
  for (;;) {
    if (t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) { t.shift(); continue; }
    if (t.length && WRAPPERS.has(baseName(t[0]))) { t.shift(); while (t.length && /^-/.test(t[0])) t.shift(); continue; }
    return t;
  }
}

// 找出 $( ... ) 和 ` ... ` 里的子命令（不处理嵌套）
function substitutions(cmd) {
  const out = []; let m;
  const re1 = /\$\(([^()]*)\)/g, re2 = /`([^`]*)`/g;
  while ((m = re1.exec(cmd))) out.push(m[1]);
  while ((m = re2.exec(cmd))) out.push(m[1]);
  return out;
}

// 重定向写入的目标文件（> >> &> 之后的词），不含 /dev/null 和文件描述符
function redirectTargets(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    if (/^\d*(>>?|&>>?|>\|)$/.test(tokens[i])) {
      const t = tokens[i + 1];
      if (!/^(\/dev\/null|nul|&\d+)$/i.test(t)) out.push(t);
    }
  }
  return out;
}

module.exports = { toWin, norm, resolveFrom, baseName, splitSegments, tokenize, stripPrefix, substitutions, redirectTargets };

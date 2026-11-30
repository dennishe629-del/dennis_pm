#!/usr/bin/env node
/**
 * Jira REST 小工具：用 dennis.he 自己的 Atlassian API Token（复用 upload_confluence.js 的 CONFIG），
 * 这样建出来的单子创建人 / 报告人都是 dennis.he，不走公司共用的 claude.ai Atlassian 连接器（那个是 Hali Wei 的账号）。
 *
 * 用法：
 *   node jira_api.js myself                    # 验证当前 Token 对应的账号
 *   node jira_api.js get <KEY>                 # 查看单子（摘要 / 状态 / 报告人 / 负责人）
 *   node jira_api.js create <issue.json>       # 按 JSON（Jira REST v3 的 fields）建单，打印单号
 *   node jira_api.js link <KEY-A> <KEY-B> [类型]  # 关联两张单子，默认 Relates
 *   node jira_api.js search "<JQL>"             # 查单子列表
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

function loadConfig() {
  const src = fs.readFileSync(path.join(__dirname, 'upload_confluence.js'), 'utf-8');
  const pick = (key) => {
    const m = src.match(new RegExp(key + "\\s*:\\s*['\"`]([^'\"`]+)['\"`]"));
    if (!m) throw new Error('upload_confluence.js 里找不到 ' + key);
    return m[1];
  };
  return { domain: pick('domain'), email: pick('email'), token: pick('token') };
}

const CONFIG = loadConfig();

// opts.version: 'api/3'（默认，description 用 ADF）/ 'api/2'（description 用 wiki 标记，可写 !图片.png!）
// opts.raw + opts.headers: 直接发原始 body（上传附件用 multipart）
function request(method, apiPath, body, opts = {}) {
  const auth = Buffer.from(`${CONFIG.email}:${CONFIG.token}`).toString('base64');
  const data = opts.raw || (body ? Buffer.from(JSON.stringify(body)) : null);
  const contentHeaders = opts.raw ? opts.headers : (data ? { 'Content-Type': 'application/json' } : {});
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: CONFIG.domain,
      path: `/rest/${opts.version || 'api/3'}` + apiPath,
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json',
        ...contentHeaders,
        ...(data ? { 'Content-Length': data.length } : {}),
      },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => {
        const json = buf ? JSON.parse(buf) : {};
        if (res.statusCode >= 400) reject(new Error(`HTTP ${res.statusCode}: ${buf}`));
        else resolve(json);
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'myself') {
    const me = await request('GET', '/myself');
    console.log(JSON.stringify({ accountId: me.accountId, displayName: me.displayName, email: me.emailAddress }, null, 2));
  } else if (cmd === 'get' && arg) {
    const i = await request('GET', `/issue/${arg}?fields=summary,status,reporter,assignee,creator,issuetype,project,parent`);
    const f = i.fields;
    console.log(JSON.stringify({
      key: i.key, summary: f.summary, type: f.issuetype?.name, project: f.project?.key, status: f.status?.name,
      creator: f.creator?.displayName, reporter: f.reporter?.displayName, assignee: f.assignee?.displayName,
      parent: f.parent ? `${f.parent.key} ${f.parent.fields?.summary} (${f.parent.fields?.issuetype?.name})` : null,
    }, null, 2));
  } else if (cmd === 'set-parent' && arg && process.argv[4]) {
    // node jira_api.js set-parent <KEY> <父项 KEY>：挂到计划 / 长篇故事下，如 IT-16579 IT-2026Q4-IT SUPPORT
    await request('PUT', `/issue/${arg}`, { fields: { parent: { key: process.argv[4] } } });
    console.log(`已把 ${arg} 挂到 ${process.argv[4]} 下`);
  } else if (cmd === 'search' && arg) {
    const r = await request('POST', '/search/jql', { jql: arg, maxResults: 15, fields: ['summary', 'issuetype', 'status', 'assignee', 'created', 'priority', 'labels', 'components'] });
    for (const i of r.issues || []) {
      const f = i.fields;
      console.log([i.key, f.created?.slice(0, 10), f.issuetype?.name, f.status?.name, f.priority?.name, f.assignee?.displayName || '-', (f.labels || []).join('|'), f.summary].join('\t'));
    }
  } else if (cmd === 'link' && arg && process.argv[4]) {
    // node jira_api.js link <KEY-A> <KEY-B> [类型，默认 Relates]
    await request('POST', '/issueLink', { type: { name: process.argv[5] || 'Relates' }, inwardIssue: { key: arg }, outwardIssue: { key: process.argv[4] } });
    console.log(`已关联 ${arg} ↔ ${process.argv[4]}`);
  } else if (cmd === 'attach' && arg && process.argv[4]) {
    // node jira_api.js attach <KEY> <文件>：上传附件（同名会再传一份，Jira 不覆盖）
    const file = process.argv[4];
    const boundary = '----jira' + Date.now();
    const raw = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(file)}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      fs.readFileSync(file),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await request('POST', `/issue/${arg}/attachments`, null, {
      raw, headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'X-Atlassian-Token': 'no-check' },
    });
    console.log(`已上传 ${res.map((a) => `${a.filename}（id ${a.id}）`).join('、')}`);
  } else if (cmd === 'media' && arg) {
    // node jira_api.js media <KEY>：看描述里有没有内嵌图片，以及附件列表
    const i = await request('GET', `/issue/${arg}?fields=description,attachment`);
    const nodes = (i.fields.description?.content || []).filter((n) => n.type === 'mediaSingle');
    console.log('内嵌图片:', nodes.length, JSON.stringify(nodes.map((n) => n.content?.[0]?.attrs)));
    console.log('附件:', (i.fields.attachment || []).map((a) => `${a.filename}（id ${a.id}）`).join('、'));
  } else if (cmd === 'fix-media' && arg && process.argv[4]) {
    // node jira_api.js fix-media <KEY> <原图宽x高> [显示宽度px，默认 450]：wiki 插图后 Jira 记的尺寸常不对，按原图比例改回
    const [w, h] = process.argv[4].split('x').map(Number);
    const show = Number(process.argv[5] || 450);
    const i = await request('GET', `/issue/${arg}?fields=description`);
    const doc = i.fields.description;
    for (const n of doc.content.filter((x) => x.type === 'mediaSingle')) {
      n.attrs = { layout: 'center', width: show, widthType: 'pixel' };
      Object.assign(n.content[0].attrs, { width: w, height: h });
    }
    await request('PUT', `/issue/${arg}`, { fields: { description: doc } });
    console.log(`已把 ${arg} 描述里的图片改为 ${w}x${h}，显示宽 ${show}px`);
  } else if (cmd === 'get-wiki' && arg) {
    // node jira_api.js get-wiki <KEY> [输出文件]：取描述的 wiki 标记版本，方便插图后用 set-wiki 写回
    const i = await request('GET', `/issue/${arg}?fields=description`, null, { version: 'api/2' });
    if (process.argv[4]) fs.writeFileSync(process.argv[4], i.fields.description || '');
    else console.log(i.fields.description || '');
  } else if (cmd === 'set-wiki' && arg && process.argv[4]) {
    // node jira_api.js set-wiki <KEY> <wiki 文件>：用 wiki 标记整体替换描述（!附件名.png|width=600! 显示附件图片）
    await request('PUT', `/issue/${arg}`, { fields: { description: fs.readFileSync(process.argv[4], 'utf-8') } }, { version: 'api/2' });
    console.log(`已更新 ${arg} 描述`);
  } else if (cmd === 'create' && arg) {
    const fields = JSON.parse(fs.readFileSync(arg, 'utf-8'));
    const res = await request('POST', '/issue', { fields });
    console.log(`已创建 ${res.key}  https://${CONFIG.domain}/browse/${res.key}`);
  } else {
    console.log('用法: node jira_api.js myself | get <KEY> | create <issue.json>');
    process.exit(1);
  }
}

main().catch((e) => { console.error('错误:', e.message); process.exit(1); });

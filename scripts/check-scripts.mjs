#!/usr/bin/env node
/**
 * 自动化脚本静态与冒烟自检（零外部依赖、不发起网络/LLM 请求）
 *
 * 检查项：
 *   1. 对 scripts/ 下所有 .mjs 执行 `node --check` 语法校验
 *   2. 真实 import() 所有 scripts/daily/ 库模块，捕获顶层 ReferenceError 与导入错误
 *   3. 核对入口脚本中 `import { ... } from './...'` 引用的命名导出是否真实存在
 *   4. 扫描提示词等模板字符串中容易绕过 `node --check` 的未转义反引号（如 `**加粗**`）
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS_DIR = join(ROOT, 'scripts');

// 顶层会直接执行 CLI 逻辑的入口脚本（不做动态 import，改为语法 + 导出引用 + 文本扫描）
const CLI_ENTRY_FILES = new Set([
  'scripts/check-scripts.mjs',
  'scripts/indexnow.mjs',
  'scripts/daily/generate.mjs',
  'scripts/daily/generate-weekly.mjs',
  'scripts/daily/sync-i18n.mjs',
  'scripts/daily/notify-email.mjs',
]);

function toPosixRel(absPath) {
  return relative(ROOT, absPath).replace(/\\/g, '/');
}

function collectMjsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectMjsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(full);
  }
  return out.sort();
}

const errors = [];
const files = collectMjsFiles(SCRIPTS_DIR);

// 1. 语法校验
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString('utf8').trim() : err.message;
    errors.push(`[syntax] ${toPosixRel(file)}\n${stderr}`);
  }
}

// 2. 库模块动态 import 冒烟测试
const loadedExports = new Map();
for (const file of files) {
  const rel = toPosixRel(file);
  if (CLI_ENTRY_FILES.has(rel)) continue;
  try {
    const mod = await import(pathToFileURL(file).href);
    loadedExports.set(rel, new Set(Object.keys(mod)));
  } catch (err) {
    errors.push(`[import] ${rel}: ${err.stack || err.message}`);
  }
}

// 3. 核对所有脚本对本地相对路径模块的命名导出引用
const importRe = /^import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/gm;
for (const file of files) {
  const rel = toPosixRel(file);
  const content = readFileSync(file, 'utf8');
  for (const match of content.matchAll(importRe)) {
    const specifiers = match[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/\s+as\s+/)[0].trim());
    const targetAbs = resolve(dirname(file), match[2]);
    const targetRel = toPosixRel(targetAbs);

    if (!existsSync(targetAbs)) {
      errors.push(`[export] ${rel} 引用了不存在的模块: ${match[2]}`);
      continue;
    }
    const available = loadedExports.get(targetRel);
    if (!available) continue;
    for (const sym of specifiers) {
      if (!available.has(sym)) {
        errors.push(`[export] ${rel} 引用了 ${targetRel} 中不存在的导出: ${sym}`);
      }
    }
  }
}

// 4. 扫描模板字符串中易绕过语法检查的未转义反引号
for (const file of files) {
  const rel = toPosixRel(file);
  if (rel === 'scripts/check-scripts.mjs') continue;
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    // 典型误伤：在反引号模板字符串内写 Markdown 行内代码加粗 `**...**`，会被 JS 解析为幂运算
    if (/(?<!\\)`\*\*|\*\*(?<!\\)`/.test(line)) {
      errors.push(
        `[template] ${rel}:${lineNo} 检测到疑似未转义反引号与 ** 相邻（会截断模板字符串并触发幂运算）:\n  ${line.trim()}`,
      );
      return;
    }
    // 兜底：多行中文提示词行内若出现 >=2 个未转义反引号，极大概率是未转义的 Markdown 行内代码
    const unescapedBackticks = (line.match(/(?<!\\)`/g) || []).length;
    const isCodeStatement =
      /^\s*(const|let|var|return|throw|console\.|system:|user:|description:|title:|summary:|case |default:|\w+\s*[:=]|if\s*\(|else\b|\})/.test(
        line,
      );
    if (unescapedBackticks >= 2 && /[\u4e00-\u9fa5]/.test(line) && !/\$\{/.test(line) && !isCodeStatement) {
      errors.push(
        `[template] ${rel}:${lineNo} 中文文本行内出现多个未转义反引号，请确认是否需转义为 \\\`:\n  ${line.trim()}`,
      );
    }
  });
}

if (errors.length > 0) {
  console.error(`[scripts:check] 发现 ${errors.length} 个问题:\n`);
  for (const e of errors) console.error(`- ${e}\n`);
  process.exit(1);
}

console.log(
  `[scripts:check] 全部通过：语法校验 ${files.length} 个脚本 / 加载 ${loadedExports.size} 个库模块 / 导出引用与模板字符串扫描均无异常。`,
);

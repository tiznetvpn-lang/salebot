#!/usr/bin/env node
/**
 * بررسی سلامت مینی‌اپ: سینتکس جاوااسکریپت درون miniapp.html و
 * نبودِ قانون تکراری/قدیمی برای نمای مشتری.
 * بدون اجرای کد؛ فقط کامپایل می‌شود تا خطای سینتکس در CI گرفته شود.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'public', 'miniapp.html');
const html = fs.readFileSync(file, 'utf8');

const closeStyle = html.indexOf('</style>');
if (closeStyle < 0) throw new Error('miniapp.html: تگ </style> پیدا نشد');
const openScript = html.indexOf('<script>', closeStyle);
const closeScript = html.indexOf('</script>', openScript);
if (openScript < 0 || closeScript < 0) throw new Error('miniapp.html: بلوک اسکریپت درون‌خطی پیدا نشد');

const source = html.slice(openScript + '<script>'.length, closeScript);
try {
  new vm.Script(source, { filename: 'miniapp-inline.js' });
} catch (error) {
  console.error('❌ خطای سینتکس در اسکریپت درون‌خطی miniapp.html:');
  console.error(error.message);
  process.exit(1);
}

// ---------------------------------------------------------------- CSS lint
// jsdom در CI نصب نیست؛ در عوض قواعد حیاتیِ جلوگیری از بیرون‌زدن متن را
// نگهبانی می‌کنیم: متن‌های توضیحی و سلول‌های جدول موبایل باید امکان wrap داشته باشند.
const openStyle = html.indexOf('<style>');
const css = html.slice(openStyle + '<style>'.length, closeStyle);

function cssRules(source) {
  const out = [];
  let i = 0;
  const readBlock = (start, context) => {
    let depth = 1, j = start;
    while (j < source.length && depth > 0) {
      if (source[j] === '{') depth++;
      else if (source[j] === '}') depth--;
      j++;
    }
    const body = source.slice(start, j - 1);
    if (/^\s*@(media|supports|layer)/.test(context)) {
      const nested = [];
      let k = 0;
      while (k < body.length) {
        const brace = body.indexOf('{', k);
        if (brace < 0) break;
        const selector = body.slice(k, brace).trim();
        if (!selector) break;
        let d = 1, m = brace + 1;
        while (m < body.length && d > 0) {
          if (body[m] === '{') d++;
          else if (body[m] === '}') d--;
          m++;
        }
        nested.push({ selector, decls: body.slice(brace + 1, m - 1), media: context });
        k = m;
      }
      out.push(...nested);
    } else if (!/^\s*@/.test(context)) {
      out.push({ selector: context.trim(), decls: body, media: '' });
    }
    return j;
  };
  while (i < source.length) {
    const brace = source.indexOf('{', i);
    if (brace < 0) break;
    const selector = source.slice(i, brace).trim().replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!selector) { i = brace + 1; continue; }
    i = readBlock(brace + 1, selector);
  }
  return out;
}

const parsed = cssRules(css);
const problems = [];
const requiredOverflowRules = [
  ['white-space:normal !important; overflow-wrap:anywhere;', 'متن بلند توضیحی باید قابل‌شکستن باشد'],
  ['.table-wrap tbody td { white-space:normal !important; overflow:visible; overflow-wrap:anywhere;', 'سلول جدول موبایل باید متن بلند را درون کارت نمایش دهد'],
  ['.table-wrap tbody td::before { flex:0 1 38%; min-width:0; white-space:normal;', 'برچسب سلول جدول باید در عرض باریک جمع شود'],
  ['min-width:0; max-width:100%; white-space:normal !important; overflow:visible;', 'مقدار جدول نباید از ظرف خود بیرون بزند']
];
for (const [rule, reason] of requiredOverflowRules) {
  if (!css.includes(rule)) problems.push(reason);
}
if (/(word-break\s*:\s*break-all)/.test(css)) problems.push('word-break:break-all نباید متن فارسی را به‌شکل نامناسب خرد کند');
// نمونه‌های طراحی (design/variants/*.css) هم نباید قاعدهٔ تک‌خطی را بشکنند
const variantsDir = path.join(here, '..', 'design', 'variants');
if (fs.existsSync(variantsDir)) {
  for (const name of fs.readdirSync(variantsDir).filter((f) => f.endsWith('.css'))) {
    const body = fs.readFileSync(path.join(variantsDir, name), 'utf8');
    if (/white-space\s*:\s*normal/.test(body)) problems.push(`white-space:normal در design/variants/${name}`);
    if (/(overflow-wrap\s*:\s*(anywhere|break-word)|word-break\s*:\s*(break-all|break-word))/.test(body)) problems.push(`شکستن کلمه در design/variants/${name}`);
  }
}

if (problems.length) {
  console.error('❌ قواعد ایمنیِ شکستن متن در مینی‌اپ ناقص‌اند:');
  for (const p of problems) console.error('   • ' + p);
  process.exit(1);
}

const legacy = /\.(customer-quick|customer-hero|customer-kpi|store-plan|plan-card|plan-spec|plan-buy|plan-summary|plan-billing-chip|customer-sub-card|customer-transaction)\b/.test(html);
if (legacy) {
  console.error('❌ قانون CSS قدیمیِ نمای مشتری در miniapp.html باقی مانده است.');
  process.exit(1);
}

console.log('✅ miniapp.html: اسکریپت سالم و قواعد جلوگیری از بیرون‌زدن متن بررسی شدند.');

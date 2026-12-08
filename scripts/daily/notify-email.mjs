#!/usr/bin/env node
/**
 * SMTP 邮件告警通知（用于自动任务失败时发送告警，支持 QQ/163/Gmail/任意 SMTP）
 *
 * 用法：
 *   node scripts/daily/notify-email.mjs --test
 *   node scripts/daily/notify-email.mjs --subject "标题" --body "正文" [--log logs/daily-2026-12-07.log]
 */
import { existsSync, readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { loadEnv } from './http.mjs';

loadEnv();

export async function sendAlertEmail({ subject, body, logPath } = {}) {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const to = (process.env.ALERT_EMAIL_TO || user).trim();
  const from = (process.env.ALERT_EMAIL_FROM || user).trim();

  if (!host || !user || !pass || !to) {
    console.log('[notify] 未配置完整 SMTP 参数（SMTP_HOST/SMTP_USER/SMTP_PASS/ALERT_EMAIL_TO），跳过邮件发送。');
    return false;
  }

  let fullText = body || '';
  if (logPath && existsSync(logPath)) {
    const tail = readFileSync(logPath, 'utf8').split(/\r?\n/).slice(-50).join('\n');
    fullText += `\n\n--- 最近日志 (${logPath}) ---\n${tail}`;
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  await transporter.sendMail({
    from: `"DK说自动任务" <${from}>`,
    to,
    subject: subject || '[DK说] 美股日报自动任务异常告警',
    text: fullText,
  });

  console.log(`[notify] 告警邮件已发送至 ${to}`);
  return true;
}

// CLI 直接调用入口
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain) {
  const argv = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : '';
  };

  if (argv.includes('--test')) {
    sendAlertEmail({
      subject: '[DK说] 邮件告警测试成功',
      body: `这是一封来自 DK说 自动发布系统的测试邮件。\n发送时间：${new Date().toLocaleString('zh-CN')}`,
    }).catch((err) => {
      console.error(`[notify] 测试邮件发送失败: ${err.message}`);
      process.exit(1);
    });
  } else {
    sendAlertEmail({
      subject: getArg('--subject') || '[DK说] 自动任务失败告警',
      body: getArg('--body') || '自动任务执行异常，请查看日志。',
      logPath: getArg('--log'),
    }).catch((err) => {
      console.error(`[notify] 告警邮件发送失败: ${err.message}`);
      process.exit(1);
    });
  }
}

import axios from 'axios';
import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import prisma from 'lib/prisma';

export async function deleteDaftraJournal(journalId: string): Promise<{
  deleted: boolean;
  message: string;
}> {
  const cleanId = String(journalId || '').trim();
  if (!cleanId || !/^\d+$/.test(cleanId)) {
    return {
      deleted: false,
      message: 'رقم القيد في دفترة غير رقمي (قد يكون مرحلاً يدوياً)',
    };
  }

  const subdomain = process.env.DAFTRA_SUBDOMAIN;
  const apiKey = process.env.DAFTRA_API_KEY;
  if (!subdomain || !apiKey) {
    return {
      deleted: false,
      message: 'إعدادات الربط مع دفترة غير مكتملة في الخادم',
    };
  }

  try {
    const res = await axios.delete(
      `https://${subdomain}.daftra.com/api2/journals/${cleanId}.json`,
      {
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          APIKEY: apiKey,
        },
        timeout: 15000,
      }
    );
    if (res.status >= 200 && res.status < 300) {
      return { deleted: true, message: `تم حذف القيد #${cleanId} من دفترة بنجاح` };
    }
    return { deleted: false, message: `تعذر حذف القيد #${cleanId} من دفترة` };
  } catch (err: any) {
    const msg =
      err?.response?.data?.message ||
      err?.response?.data?.error ||
      err?.message ||
      'فشل في حذف القيد من دفترة';
    return { deleted: false, message: String(msg) };
  }
}

export async function notifyAccountingReviewers(params: {
  title: string;
  subject: string;
  message: string;
  messageHtml?: string;
  rows: Array<{ label: string; value: string }>;
  accentColor?: string;
}) {
  try {
    const users = await prisma.user.findMany({ include: { role: true } });
    const reviewers = users.filter((u) => {
      let perms = u.role?.permissions as any;
      if (typeof perms === 'string') {
        try {
          perms = JSON.parse(perms);
        } catch {
          perms = {};
        }
      }
      const acc = perms?.['إدارة المحاسبة'] || {};
      return (
        (acc['عرض صفحة المراجعة'] === true || acc['عرض صفحة المراجعة '] === true) &&
        Boolean(u.username)
      );
    });

    const canEmail = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    const transporter = canEmail
      ? nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: Number(process.env.SMTP_PORT) === 465,
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
        })
      : null;

    const logoPath = path.join(process.cwd(), 'public', 'coloredlogo.png');
    const hasLogo = fs.existsSync(logoPath);
    const color = params.accentColor || '#B45309';

    const rowsHtml = params.rows
      .map(
        (r, idx) => `
        <tr>
          <td style="padding: 10px; border: 1px solid #ddd; background-color: ${
            idx % 2 === 0 ? '#fff' : '#fafafa'
          }; font-weight: bold; width: 38%;">${r.label}</td>
          <td style="padding: 10px; border: 1px solid #ddd; background-color: ${
            idx % 2 === 0 ? '#fff' : '#fafafa'
          };">${r.value}</td>
        </tr>`
      )
      .join('');

    for (const u of reviewers) {
      const uname = u.username?.toLowerCase().trim();
      if (!uname) continue;

      await prisma.notifications
        .create({
          data: {
            title: params.title.slice(0, 55),
            type: 'daftra_sync_alert',
            message: params.message.slice(0, 250),
            userId: uname,
            isRead: false,
          },
        })
        .catch((e) => console.error('Reviewer notif error:', e));

      if (transporter && u.email) {
        try {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: u.email,
            subject: params.subject,
            text: params.message,
            ...(hasLogo
              ? {
                  attachments: [
                    {
                      filename: 'coloredlogo.png',
                      path: logoPath,
                      cid: 'rawaeslogo',
                    },
                  ],
                }
              : {}),
            html: `<div dir="rtl" style="font-family: Arial, sans-serif; padding: 20px; background-color: #f9f9f9; border-radius: 10px; max-width: 600px; margin: 0 auto; color: #333; border: 1px solid #ddd;">
                     ${
                       hasLogo
                         ? '<div style="text-align: center; margin-bottom: 20px;"><img src="cid:rawaeslogo" alt="روائع" style="max-height: 80px;" /></div>'
                         : ''
                     }
                     <h2 style="color: ${color}; text-align: center; border-bottom: 2px solid ${color}; padding-bottom: 10px;">${params.title}</h2>
                     <div style="font-size: 14px; line-height: 1.8; margin-bottom: 18px;">${params.messageHtml || params.message}</div>
                     <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                       ${rowsHtml}
                     </table>
                   </div>`,
          });
        } catch (emailErr: any) {
          console.error(`Failed to email reviewer ${u.email}:`, emailErr?.message || emailErr);
        }
      }
    }
  } catch (err) {
    console.error('Error notifying accounting reviewers:', err);
  }
}

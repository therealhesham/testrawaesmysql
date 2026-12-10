import prisma from 'lib/prisma';
import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import { createAutoCustodyFeedRequest } from 'lib/internalRequests';

export const CUSTODY_MIN_BALANCE_KEY = 'custody_min_balance';
export const CUSTODY_LOW_ALERTED_KEY = 'custody_low_balance_alerted';

export async function getSystemSetting(key: string): Promise<string | null> {
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ value: string | null }>>(
      'SELECT `value` FROM `SystemSetting` WHERE `key` = ? LIMIT 1',
      key
    );
    return rows?.[0]?.value ?? null;
  } catch {
    return null;
  }
}

export async function setSystemSetting(key: string, value: string | null): Promise<void> {
  await prisma.$executeRawUnsafe(
    'INSERT INTO `SystemSetting` (`key`, `value`, `updatedAt`) VALUES (?, ?, NOW(3)) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), `updatedAt` = NOW(3)',
    key,
    value
  );
}

export async function getCurrentCustodyBalance(): Promise<number> {
  const [cashAgg, detailAgg] = await Promise.all([
    prisma.employeeCash.aggregate({
      where: { isTemporary: false },
      _sum: { receivedAmount: true, expenseAmount: true },
    }),
    prisma.employeeCashDetail.aggregate({
      _sum: { debit: true, credit: true },
    }),
  ]);

  const totalReceived =
    Number(cashAgg._sum.receivedAmount || 0) + Number(detailAgg._sum.debit || 0);
  const totalExpenses =
    Number(cashAgg._sum.expenseAmount || 0) + Number(detailAgg._sum.credit || 0);

  return Number((totalReceived - totalExpenses).toFixed(2));
}

export async function getCustodyMonitorStatus() {
  const [currentBalance, rawMinBalance, rawAlerted] = await Promise.all([
    getCurrentCustodyBalance(),
    getSystemSetting(CUSTODY_MIN_BALANCE_KEY),
    getSystemSetting(CUSTODY_LOW_ALERTED_KEY),
  ]);

  const parsedMin =
    rawMinBalance !== null && rawMinBalance !== '' && !Number.isNaN(Number(rawMinBalance))
      ? Number(rawMinBalance)
      : null;

  return {
    currentBalance,
    minBalance: parsedMin,
    alreadyAlerted: rawAlerted === '1',
  };
}

export interface CustodyMonitorCheckResult {
  enabled: boolean;
  triggered: boolean;
  alreadyAlerted?: boolean;
  currentBalance: number;
  minBalance: number | null;
  notifiedCount?: number;
}

/**
 * Checks current custody balance against the configured minimum threshold.
 * When balance drops to or below the threshold, notifies all users who have
 * `إدارة المحاسبة -> إضافة` (custody feed) permission.
 */
export async function checkAndNotifyCustodyLowBalance(): Promise<CustodyMonitorCheckResult> {
  const { currentBalance, minBalance, alreadyAlerted } = await getCustodyMonitorStatus();

  if (minBalance === null || minBalance < 0) {
    return {
      enabled: false,
      triggered: false,
      currentBalance,
      minBalance: null,
    };
  }

  if (currentBalance > minBalance) {
    if (alreadyAlerted) {
      await setSystemSetting(CUSTODY_LOW_ALERTED_KEY, '0');
    }
    return {
      enabled: true,
      triggered: false,
      currentBalance,
      minBalance,
    };
  }

  // Always ensure an open auto custody-feed request exists with the up-to-date required amount (minBalance - currentBalance)
  let autoRequestNumber = '';
  try {
    const autoReq = await createAutoCustodyFeedRequest({ currentBalance, minBalance });
    autoRequestNumber = autoReq.requestNumber;
  } catch (reqErr) {
    console.error('Failed to auto-create custody feed request:', reqErr);
  }

  if (alreadyAlerted) {
    return {
      enabled: true,
      triggered: false,
      alreadyAlerted: true,
      currentBalance,
      minBalance,
    };
  }

  const users = await prisma.user.findMany({
    include: { role: true },
  });

  const eligibleUsers = users.filter((u) => {
    let perms = u.role?.permissions as any;
    if (typeof perms === 'string') {
      try {
        perms = JSON.parse(perms);
      } catch {
        perms = {};
      }
    }
    return (
      perms?.['إدارة الإشعارات']?.['اشعارات انخفاض رصيد العهدة - موقع وايميل'] === true &&
      Boolean(u.username)
    );
  });

  const requiredTopUp = Math.max(0, Number((minBalance - currentBalance).toFixed(2)));
  const message = `انخفض رصيد العهدة (${currentBalance.toFixed(
    2
  )} ر.س) عن الحد (${minBalance.toFixed(2)} ر.س). المطلوب: ${requiredTopUp.toFixed(2)} ر.س${
    autoRequestNumber ? ` (${autoRequestNumber})` : ''
  }.`;

  const logoPath = path.join(process.cwd(), 'public', 'coloredlogo.png');
  const hasLogo = fs.existsSync(logoPath);
  const canSendEmail = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  const transporter = canSendEmail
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

  let notifiedCount = 0;
  for (const user of eligibleUsers) {
    const normalizedUsername = user.username?.toLowerCase().trim();
    if (!normalizedUsername) continue;
    try {
      await prisma.notifications.create({
        data: {
          title: 'تنبيه انخفاض رصيد العهدة',
          type: 'custody_low_balance',
          message,
          userId: normalizedUsername,
          isRead: false,
        },
      });
      notifiedCount += 1;

      if (transporter && user.email) {
        try {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: user.email,
            subject: 'تنبيه انخفاض رصيد العهدة',
            text: message,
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
                     <h2 style="color: #B91C1C; text-align: center; border-bottom: 2px solid #B91C1C; padding-bottom: 10px;">تنبيه انخفاض رصيد العهدة</h2>
                     <p style="font-size: 16px; margin-bottom: 20px;">${message}</p>
                     <table style="width: 100%; border-collapse: collapse; font-size: 15px;">
                       <tr>
                         <td style="padding: 10px; border: 1px solid #ddd; background-color: #fff; font-weight: bold; width: 40%;">الرصيد الحالي</td>
                         <td style="padding: 10px; border: 1px solid #ddd; background-color: #fff; font-weight: bold; color: #B91C1C;" dir="ltr">${currentBalance.toFixed(2)} SAR</td>
                       </tr>
                       <tr>
                         <td style="padding: 10px; border: 1px solid #ddd; background-color: #fafafa; font-weight: bold;">الحد الأدنى المحدد</td>
                         <td style="padding: 10px; border: 1px solid #ddd; background-color: #fafafa;" dir="ltr">${minBalance.toFixed(2)} SAR</td>
                       </tr>
                     </table>
                   </div>`,
          });
        } catch (emailErr: any) {
          console.error(`Failed to email user ${user.email} for low custody balance:`, emailErr?.message || emailErr);
        }
      }
    } catch (err) {
      console.error(`Failed to notify user ${normalizedUsername} for low custody balance:`, err);
    }
  }

  if (notifiedCount > 0) {
    await setSystemSetting(CUSTODY_LOW_ALERTED_KEY, '1');
  }

  return {
    enabled: true,
    triggered: true,
    currentBalance,
    minBalance,
    notifiedCount,
  };
}

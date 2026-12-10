import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '../globalprisma';
import { checkAccountingPermission } from 'lib/accountingPermissions';
import { logAccountingActionFromRequest } from 'lib/accountingLogger';

export interface ExpenseCardItem {
  id: number;
  name: string;
  cardNumber: string;
  last4: string;
  displayName: string;
  isActive: boolean;
  isDefault: boolean;
}

function formatCardItem(r: any): ExpenseCardItem {
  const name = String(r.name || '').trim();
  const cardNumber = String(r.cardNumber || '').replace(/\D/g, '');
  const last4 = cardNumber.length >= 4 ? cardNumber.slice(-4) : '';
  const displayName = last4 ? `${name} - ${last4}` : name;
  return {
    id: Number(r.id),
    name,
    cardNumber,
    last4,
    displayName,
    isActive: Boolean(r.isActive),
    isDefault: Boolean(r.isDefault),
  };
}

async function ensureTable() {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`ExpenseCard\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(255) NOT NULL,
      \`cardNumber\` VARCHAR(20) NULL DEFAULT NULL,
      \`isActive\` TINYINT(1) NOT NULL DEFAULT 1,
      \`isDefault\` TINYINT(1) NOT NULL DEFAULT 0,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE INDEX \`ExpenseCard_name_key\` (\`name\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await ensureTable();

    if (req.method === 'GET') {
      const rows = await prisma.$queryRaw<any[]>`
        SELECT id, name, cardNumber, isActive, isDefault
        FROM ExpenseCard
        WHERE isActive = 1
        ORDER BY isDefault DESC, id ASC
      `;
      return res.status(200).json({ cards: rows.map(formatCardItem) });
    }

    if (req.method === 'POST') {
      const perm = await checkAccountingPermission(req, 'إدارة بطاقات المصروفات');
      if (!perm.allowed) {
        return res.status(perm.status).json({ error: perm.error });
      }
      const name = String(req.body?.name || '').trim();
      const digits = String(req.body?.cardNumber || '').replace(/\D/g, '');

      if (!name) {
        return res.status(400).json({ error: 'اسم بطاقة المصروفات مطلوب' });
      }
      if (digits.length !== 16) {
        return res.status(400).json({ error: 'رقم البطاقة مطلوب ويجب أن يتكون من 16 رقماً' });
      }

      const existing = await prisma.$queryRaw<{ id: number; isActive: number; isDefault: number }[]>`
        SELECT id, isActive, isDefault FROM ExpenseCard WHERE name = ${name} LIMIT 1
      `;

      const defaultExists = await prisma.$queryRaw<{ id: number }[]>`
        SELECT id FROM ExpenseCard WHERE isActive = 1 AND isDefault = 1 LIMIT 1
      `;
      const shouldBeDefault = defaultExists.length === 0 ? 1 : 0;

      if (existing.length > 0) {
        if (existing[0].isActive) {
          return res.status(400).json({ error: 'هذه البطاقة مسجلة مسبقاً' });
        }
        await prisma.$executeRaw`
          UPDATE ExpenseCard
          SET isActive = 1, cardNumber = ${digits}, isDefault = ${shouldBeDefault}, updatedAt = NOW(3)
          WHERE id = ${existing[0].id}
        `;
        const card = formatCardItem({
          id: existing[0].id,
          name,
          cardNumber: digits,
          isActive: true,
          isDefault: Boolean(shouldBeDefault),
        });
        await logAccountingActionFromRequest(req, {
          action: `إضافة بطاقة مصروفات - ${card.displayName}`,
          actionType: 'add_expense_card',
          actionStatus: 'success',
          actionNotes: `إضافة/تفعيل بطاقة المصروفات (${card.displayName})`,
        });
        return res.status(201).json({
          card,
          message: 'تمت إضافة بطاقة المصروفات بنجاح',
        });
      }

      await prisma.$executeRaw`
        INSERT INTO ExpenseCard (name, cardNumber, isActive, isDefault, createdAt, updatedAt)
        VALUES (${name}, ${digits}, 1, ${shouldBeDefault}, NOW(3), NOW(3))
      `;

      const created = await prisma.$queryRaw<any[]>`
        SELECT id, name, cardNumber, isActive, isDefault FROM ExpenseCard WHERE name = ${name} LIMIT 1
      `;

      const createdCard = formatCardItem(created[0]);
      await logAccountingActionFromRequest(req, {
        action: `إضافة بطاقة مصروفات - ${createdCard.displayName}`,
        actionType: 'add_expense_card',
        actionStatus: 'success',
        actionNotes: `إضافة بطاقة المصروفات (${createdCard.displayName})`,
      });

      return res.status(201).json({
        card: createdCard,
        message: 'تمت إضافة بطاقة المصروفات بنجاح',
      });
    }

    if (req.method === 'PUT') {
      const perm = await checkAccountingPermission(req, 'إدارة بطاقات المصروفات');
      if (!perm.allowed) {
        return res.status(perm.status).json({ error: perm.error });
      }
      const id = Number(req.body?.id);
      if (!id) {
        return res.status(400).json({ error: 'معرف البطاقة مطلوب' });
      }

      // Set default card
      if (req.body?.isDefault === true) {
        const current = await prisma.$queryRaw<any[]>`
          SELECT id, name, cardNumber, isActive, isDefault FROM ExpenseCard WHERE id = ${id} LIMIT 1
        `;
        if (current.length === 0) {
          return res.status(404).json({ error: 'البطاقة غير موجودة' });
        }

        await prisma.$executeRaw`UPDATE ExpenseCard SET isDefault = 0`;
        await prisma.$executeRaw`UPDATE ExpenseCard SET isDefault = 1, updatedAt = NOW(3) WHERE id = ${id}`;

        const defaultCard = formatCardItem({ ...current[0], isDefault: true });
        await logAccountingActionFromRequest(req, {
          action: `تعيين بطاقة مصروفات افتراضية - ${defaultCard.displayName}`,
          actionType: 'update_expense_card',
          actionStatus: 'success',
          actionNotes: `تعيين البطاقة (${defaultCard.displayName}) كبطاقة افتراضية`,
        });

        return res.status(200).json({
          card: defaultCard,
          message: 'تم تعيين البطاقة الافتراضية بنجاح',
        });
      }

      // Update card name and 16-digit number
      const name = String(req.body?.name || '').trim();
      const digits = String(req.body?.cardNumber || '').replace(/\D/g, '');
      if (!name) {
        return res.status(400).json({ error: 'اسم البطاقة مطلوب' });
      }
      if (digits.length !== 16) {
        return res.status(400).json({ error: 'رقم البطاقة مطلوب ويجب أن يتكون من 16 رقماً' });
      }

      const duplicate = await prisma.$queryRaw<{ id: number }[]>`
        SELECT id FROM ExpenseCard WHERE name = ${name} AND id <> ${id} LIMIT 1
      `;
      if (duplicate.length > 0) {
        return res.status(400).json({ error: 'يوجد بطاقة أخرى بنفس هذا الاسم' });
      }

      const current = await prisma.$queryRaw<any[]>`
        SELECT id, name, cardNumber, isDefault FROM ExpenseCard WHERE id = ${id} LIMIT 1
      `;
      if (current.length === 0) {
        return res.status(404).json({ error: 'البطاقة غير موجودة' });
      }

      const oldItem = formatCardItem(current[0]);

      await prisma.$executeRaw`
        UPDATE ExpenseCard SET name = ${name}, cardNumber = ${digits}, updatedAt = NOW(3) WHERE id = ${id}
      `;

      const newItem = formatCardItem({
        id,
        name,
        cardNumber: digits,
        isActive: true,
        isDefault: Boolean(current[0].isDefault),
      });

      if (oldItem.displayName && oldItem.displayName !== newItem.displayName) {
        await prisma.$executeRaw`
          UPDATE EmployeeCash SET expenseCard = ${newItem.displayName}
          WHERE expenseCard = ${oldItem.displayName} OR expenseCard = ${oldItem.name}
        `;
        await prisma.$executeRaw`
          UPDATE EmployeeCashDetail SET expenseCard = ${newItem.displayName}
          WHERE expenseCard = ${oldItem.displayName} OR expenseCard = ${oldItem.name}
        `;
      }

      await logAccountingActionFromRequest(req, {
        action: `تعديل بطاقة مصروفات - ${newItem.displayName}`,
        actionType: 'update_expense_card',
        actionStatus: 'success',
        actionNotes: `تعديل بطاقة المصروفات من (${oldItem.displayName}) إلى (${newItem.displayName})`,
      });

      return res.status(200).json({
        card: newItem,
        message: 'تم تعديل بطاقة المصروفات بنجاح',
      });
    }

    if (req.method === 'DELETE') {
      const perm = await checkAccountingPermission(req, 'إدارة بطاقات المصروفات');
      if (!perm.allowed) {
        return res.status(perm.status).json({ error: perm.error });
      }
      const id = Number(req.query?.id || req.body?.id);
      if (!id) {
        return res.status(400).json({ error: 'معرف البطاقة مطلوب' });
      }

      const current = await prisma.$queryRaw<any[]>`
        SELECT id, name, cardNumber FROM ExpenseCard WHERE id = ${id} LIMIT 1
      `;
      const deletedLabel = current.length > 0 ? formatCardItem(current[0]).displayName : `#${id}`;

      await prisma.$executeRaw`
        DELETE FROM ExpenseCard WHERE id = ${id}
      `;

      await logAccountingActionFromRequest(req, {
        action: `حذف بطاقة مصروفات - ${deletedLabel}`,
        actionType: 'delete_expense_card',
        actionStatus: 'success',
        actionNotes: `حذف بطاقة المصروفات (${deletedLabel})`,
      });

      return res.status(200).json({ message: 'تم حذف بطاقة المصروفات بنجاح' });
    }

    res.setHeader('Allow', ['GET', 'POST', 'PUT', 'DELETE']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  } catch (error) {
    console.error('Error in /api/expense-cards:', error);
    return res.status(500).json({ error: 'حدث خطأ في إدارة بطاقات المصروفات' });
  }
}

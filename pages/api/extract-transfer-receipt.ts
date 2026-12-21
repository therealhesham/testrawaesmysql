import type { NextApiRequest, NextApiResponse } from 'next';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

const EXTRACTION_PROMPT = `أنت نظام دقيق لاستخراج مبلغ الحوالة البنكية من صورة أو ملف PDF لإيصال حوالة.
المطلوب: استخرج **فقط** مبلغ الحوالة الأساسي المحوّل (Transfer Amount / المبلغ).
مهم جداً:
- لا تحسب أو تضف رسوم التحويل (Transfer Fee / Commission).
- لا تحسب أو تضف ضريبة القيمة المضافة (VAT / Tax).
- لا تُرجع الإجمالي شامل الرسوم والضريبة إذا كان مبلغ الحوالة الأساسي مذكوراً بشكل منفصل.
- استخرج الرقم فقط (بدون عملة أو فواصل آلاف).

أرجع النتيجة بصيغة JSON فقط بدون أي نص إضافي:
{"amount": 5000}
أو إذا لم يتضح المبلغ:
{"amount": null}`;

function parseAmountFromText(raw: string): number | null {
  const cleaned = raw
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    const num = Number(parsed?.amount);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
    return null;
  } catch {
    const match = cleaned.match(/"amount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > 0) return num;
    }
    return null;
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = process.env.OPENROUTER_API_KEY;
  if (!token) {
    return res.status(500).json({ error: 'OPENROUTER_API_KEY is not configured' });
  }

  const { dataUrl, mimeType } = req.body || {};
  if (!dataUrl || typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Missing file dataUrl' });
  }

  try {
    const contentParts: any[] = [
      { type: 'text', text: EXTRACTION_PROMPT },
    ];

    if (mimeType === 'application/pdf') {
      contentParts.push({
        type: 'file',
        file: {
          filename: 'receipt.pdf',
          file_data: dataUrl,
        },
      });
    } else {
      contentParts.push({
        type: 'image_url',
        image_url: { url: dataUrl },
      });
    }

    const aiRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.0-flash-001',
        temperature: 0,
        messages: [
          {
            role: 'user',
            content: contentParts,
          },
        ],
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      console.error('OpenRouter receipt extraction error:', aiRes.status, errText);
      return res.status(502).json({ error: 'فشل الاتصال بخدمة الذكاء الاصطناعي' });
    }

    const data = await aiRes.json();
    const replyText: string = data?.choices?.[0]?.message?.content || '';
    const amount = parseAmountFromText(replyText);

    return res.status(200).json({ amount });
  } catch (error) {
    console.error('Receipt extraction failed:', error);
    return res.status(500).json({ error: 'حدث خطأ أثناء استخراج مبلغ الحوالة' });
  }
}

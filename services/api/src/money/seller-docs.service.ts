import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  KIND_LABEL,
  payoutRef,
  SELLER_DOC_LINK_MINUTES,
  type SellerDocLink,
  type SellerDocView,
  type SellerReceiptView,
  type SellerStatementView,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { sellerBankAccounts, sellerProfiles, users, withdrawals } from '../db/schema';
import { FinanceService } from './finance.service';

const DAY = 86400_000;
const TRIPOLI = 2 * 3600_000;
/** A Tripoli date (YYYY-MM-DD) → the UTC time its day starts. */
const dayStart = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - TRIPOLI);
const tripoliDate = (at: Date) => new Date(at.getTime() + TRIPOLI).toISOString().slice(0, 10);

type Stored = SellerDocLink & { sellerId: string };

/**
 * The shop's statement and receipts, opened from the app in the browser (to print as PDF or
 * download as Excel) through a link that works for a short while and carries no login.
 */
@Injectable()
export class SellerDocsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly finance: FinanceService,
  ) {}

  async link(sellerId: string, input: SellerDocLink) {
    if (input.kind === 'receipt') {
      const w = await this.db.query.withdrawals.findFirst({ where: and(eq(withdrawals.id, input.id), eq(withdrawals.sellerId, sellerId)) });
      if (!w) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    } else if (input.from && input.to && input.from > input.to) {
      throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
    }
    const token = randomBytes(18).toString('base64url');
    await this.kv.set(`sellerdoc:${token}`, JSON.stringify({ ...input, sellerId }), SELLER_DOC_LINK_MINUTES * 60);
    return { token };
  }

  /** The receipt button on WhatsApp: it is opened later, so the link lasts a week. */
  async receiptToken(sellerId: string, withdrawalId: string) {
    const token = randomBytes(18).toString('base64url');
    await this.kv.set(`sellerdoc:${token}`, JSON.stringify({ kind: 'receipt', id: withdrawalId, sellerId }), 7 * 86_400);
    return token;
  }

  private async stored(token: string): Promise<Stored> {
    const raw = await this.kv.get(`sellerdoc:${token}`);
    if (!raw) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return JSON.parse(raw) as Stored;
  }

  private async shopName(sellerId: string) {
    const [r] = await this.db
      .select({ shop: sellerProfiles.shopName, name: users.name })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(eq(users.id, sellerId));
    return r?.shop ?? r?.name ?? '—';
  }

  async view(token: string): Promise<SellerDocView> {
    const s = await this.stored(token);
    const shop = await this.shopName(s.sellerId);
    if (s.kind === 'receipt') {
      const [r] = await this.db
        .select({ w: withdrawals, holder: sellerBankAccounts.holderName, iban: sellerBankAccounts.iban })
        .from(withdrawals)
        .leftJoin(sellerBankAccounts, eq(sellerBankAccounts.id, withdrawals.bankAccountId))
        .where(and(eq(withdrawals.id, s.id), eq(withdrawals.sellerId, s.sellerId)));
      if (!r) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      const w = r.w;
      const receipt: SellerReceiptView = {
        kind: 'receipt',
        shop,
        reference: payoutRef(w.id),
        channel: w.channel,
        amount: w.paidAmount ?? w.amount,
        fee: w.fee ?? 0,
        status: w.status,
        holderName: w.channel === 'bank' ? (r.holder ?? null) : null,
        account: w.channel === 'bank' && r.iban ? r.iban.slice(-4) : null,
        requestedAt: w.requestedAt.toISOString(),
        paidAt: w.paidAt?.toISOString() ?? null,
        sentAt: w.sentAt?.toISOString() ?? null,
      };
      return receipt;
    }
    const now = new Date();
    const to = s.to ?? tripoliDate(now);
    const from = s.from ?? tripoliDate(new Date(now.getTime() - 29 * DAY));
    const end = new Date(Math.min(dayStart(to).getTime() + DAY, dayStart(from).getTime() + 366 * DAY));
    const lines = await this.finance.sellerLinesBetween(s.sellerId, dayStart(from), end);
    const statement: SellerStatementView = {
      kind: 'statement',
      shop,
      from,
      to,
      lines,
      totalIn: lines.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0),
      totalOut: -lines.filter((l) => l.amount < 0).reduce((a, l) => a + l.amount, 0),
    };
    return statement;
  }

  /** The statement as an Excel file, oldest line first, Arabic labels. */
  async xlsx(token: string) {
    const v = await this.view(token);
    if (v.kind !== 'statement') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('كشف الحساب', { views: [{ rightToLeft: true }] });
    ws.addRow([`وصّلي — كشف حساب ${v.shop}`]);
    ws.addRow([`من ${v.from} إلى ${v.to}`]);
    ws.addRow([]);
    const head = ws.addRow(['التاريخ', 'الحركة', 'الطلب', 'نقد / تحويل', 'المبلغ (د.ل)', 'المرجع', 'ملاحظة']);
    head.font = { bold: true };
    for (const l of [...v.lines].reverse()) {
      ws.addRow([
        new Date(new Date(l.at).getTime() + TRIPOLI).toISOString().slice(0, 16).replace('T', ' '),
        KIND_LABEL[l.kind][0],
        l.orderCode ?? '',
        l.channel === 'bank' ? 'تحويل' : l.channel === 'cash' ? 'نقد' : '',
        l.amount / 1000,
        l.ref ?? '',
        l.note ?? '',
      ]);
    }
    ws.addRow([]);
    ws.addRow(['', 'مجموع الوارد', '', '', v.totalIn / 1000]);
    ws.addRow(['', 'مجموع الصادر', '', '', -v.totalOut / 1000]);
    ws.getColumn(5).numFmt = '#,##0.000';
    [18, 22, 10, 12, 14, 18, 30].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return { name: `wasly-statement-${v.from}-${v.to}.xlsx`, buf };
  }
}

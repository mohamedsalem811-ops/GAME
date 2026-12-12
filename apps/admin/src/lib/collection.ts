import type { CollectionStatus } from '@wasly/shared';

/** Arabic, English and the badge colour for each case status. */
export const COLLECTION_STATUS_LABEL: Record<CollectionStatus, [string, string, 'waiting' | 'info' | 'problem' | 'moving' | 'done']> = {
  notices: ['تنبيهات جارية', 'Notices running', 'waiting'],
  plan: ['خطة سداد', 'Payment plan', 'info'],
  ready: ['جاهزة للإجراء القانوني', 'Ready for legal action', 'problem'],
  lawyer: ['عند المحامي', 'With the lawyer', 'moving'],
  settled: ['سُويت', 'Settled', 'done'],
};

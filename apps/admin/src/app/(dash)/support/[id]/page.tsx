import { notFound, redirect } from 'next/navigation';
import type { ChatView, StaffTicketDetail } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { SUPPORT_ROLES } from '@/lib/support';
import { SupportDesk } from '@/components/support/desk';
import '../../studio.css';

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || !SUPPORT_ROLES.includes(user.role)) redirect('/');
  const { id } = await params;
  const { lang } = await getT();
  const res = await backendFetch(`/admin/support/${id}`);
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error('support');
  const data: { ticket: StaffTicketDetail; chat: ChatView } = await res.json();
  return <SupportDesk lang={lang} me={{ id: user.id, role: user.role }} initial={data} />;
}

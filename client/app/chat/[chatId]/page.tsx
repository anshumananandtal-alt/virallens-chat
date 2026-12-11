import Chat from '@/components/chat';

export default async function ChatPage({ params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  console.log('#chatId', chatId, params)
  return <Chat chatId={chatId} />;
}

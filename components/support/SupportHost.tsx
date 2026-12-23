'use client';

import React, { useCallback } from 'react';
import { useChat } from '@/components/community/ChatSystem';
import { SupportDialog } from '@/components/support/SupportDialog';
import { ReportToSupport, SupportReportProvider } from '@/components/support/SupportErrorAction';

/**
 * Soporte dentro de la app: el cuadro «¿En qué podemos ayudarte?» y el botón
 * «¿Hablar con soporte?» de los errores. Va dentro de ChatProvider, porque cada
 * ticket es una conversación del chat.
 */
export const SupportHost: React.FC<{ open: boolean; onClose: () => void; onOpenChat: () => void; children: React.ReactNode }> = ({ open, onClose, onOpenChat, children }) => {
  const chat = useChat();
  const createTicket = chat?.createTicket;
  const setSelectedId = chat?.setSelectedId;

  const report: ReportToSupport = useCallback(
    async ({ feature, error }) => {
      if (!createTicket || !setSelectedId) throw new Error('Sin chat');
      const r = await createTicket({
        subject: `Error en ${feature}`,
        category: 'error',
        text: `Me apareció este error al usar ${feature}:\n\n"${error}"`,
        feature,
        error,
      });
      setSelectedId(r.conversationId);
      onOpenChat();
    },
    [createTicket, setSelectedId, onOpenChat]
  );

  return (
    <SupportReportProvider value={report}>
      {children}
      {open && createTicket && setSelectedId && (
        <SupportDialog
          onCreate={createTicket}
          onOpenConversation={(id) => {
            onClose();
            setSelectedId(id);
            onOpenChat();
          }}
          onClose={onClose}
        />
      )}
    </SupportReportProvider>
  );
};

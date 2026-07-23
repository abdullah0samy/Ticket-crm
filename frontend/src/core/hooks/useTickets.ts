import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api';
import { queryKeys } from '../queryKeys';

export function useTicketList(filters: Record<string, any>, endpoint: string = '/api/tickets/department') {
  return useQuery({
    queryKey: queryKeys.tickets.list(filters),
    queryFn: () => {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== '') {
          params.append(key, value.toString());
        }
      });
      return apiFetch(`${endpoint}?${params.toString()}`);
    },
    // Lists should stay fresh for a minute, reducing rapid reloading when filtering
    staleTime: 60 * 1000, 
  });
}

export function useTicketDetails(ticketId: number) {
  return useQuery({
    queryKey: queryKeys.tickets.detail(ticketId),
    queryFn: () => apiFetch(`/api/tickets/${ticketId}`),
    // Details can be cached for a minute as well
    staleTime: 60 * 1000,
    enabled: !!ticketId,
  });
}

export function useRelatedTickets(relatedTicketIds: number[]) {
  return useQuery({
    queryKey: queryKeys.tickets.related(relatedTicketIds.map(String)),
    queryFn: async () => {
      if (!relatedTicketIds || relatedTicketIds.length === 0) return [];
      
      const data = await apiFetch(`/api/tickets/department?status=all`);
      return data.tickets.filter((t: any) => relatedTicketIds.includes(t.id));
    },
    enabled: relatedTicketIds && relatedTicketIds.length > 0,
    staleTime: 60 * 1000,
  });
}

export function useUpdateTicketStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, status, resolveType, resolveExternal, resolveExternalCost, resolveExternalNote }: any) => {
      const body: any = { status };
      if (status === 'resolved') {
        body.resolveType = resolveType;
        if (resolveExternal) {
          body.resolveExternalCost = resolveExternalCost ? parseFloat(resolveExternalCost) : null;
          body.resolveExternalNote = resolveExternalNote;
        }
      }
      return apiFetch(`/api/tickets/${ticketId}/status`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    onSuccess: (data, { ticketId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tickets.detail(ticketId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.tickets.lists() });
    },
  });
}

export function useAssignTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, agentId }: { ticketId: number, agentId: number }) => 
      apiFetch(`/api/tickets/${ticketId}/assign`, {
        method: 'PUT',
        body: JSON.stringify({ agentId }),
      }),
    onSuccess: (data, { ticketId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tickets.detail(ticketId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.tickets.lists() });
    },
  });
}

export function useAddComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, content, isInternal, attachments }: any) => 
      apiFetch(`/api/tickets/${ticketId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content, isInternal, attachments }),
      }),
    onSuccess: (data, { ticketId }) => {
      // Optimistically update the cache or invalidate
      queryClient.invalidateQueries({ queryKey: queryKeys.tickets.detail(ticketId) });
    },
  });
}

export function useCreateTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ticketData: any) => 
      apiFetch('/api/tickets', {
        method: 'POST',
        body: JSON.stringify(ticketData),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tickets.all });
    },
  });
}

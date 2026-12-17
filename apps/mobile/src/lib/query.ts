import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
});

export const qk = {
  templates: ['bot-templates'] as const,
  models: (harness: string) => ['models', harness] as const,
  harness: ['harness'] as const,
  tasks: (botId?: string) => ['tasks', botId ?? 'all'] as const,
  task: (id: string) => ['task', id] as const,
  memories: (botId?: string) => ['memories', botId ?? 'all'] as const,
  routines: (botId?: string) => ['routines', botId ?? 'all'] as const,
  skills: (botId?: string) => ['skills', botId ?? 'all'] as const,
  screens: (botId: string) => ['screens', botId] as const,
  approvalsAll: ['approvals', 'all'] as const,
};

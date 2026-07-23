import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiUrl } from '../api';
import { useAuthStore } from '../../store/authStore';

export function useLogin() {
  const setAuth = useAuthStore((state) => state.setAuth);

  return useMutation({
    mutationFn: async ({ identifier, password }: any) => {
      const response = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Login failed');
      }

      return data;
    },
    onSuccess: (data) => {
      setAuth(data.user, data.accessToken);
    },
  });
}

export function useLogout() {
  const logoutAction = useAuthStore((state) => state.logout);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      logoutAction();
      // The API call is already handled by logoutAction, we just want to hook into the UI flow
    },
    onSuccess: () => {
      // Clear React Query cache entirely to prevent sensitive data from leaking to other users
      queryClient.clear();
    },
  });
}

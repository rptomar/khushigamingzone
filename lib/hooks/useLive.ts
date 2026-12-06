"use client";

import useSWR, { SWRConfiguration } from "swr";

class LiveHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new LiveHttpError(errorData.error || `HTTP error ${res.status}`, res.status);
  }
  return res.json();
};

/**
 * Enterprise live polling hook.
 * Abstracts 3s short-polling behind a unified interface ready for Pusher/Ably swap.
 */
export function useLive<T = any>(
  url: string | null,
  options?: SWRConfiguration
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(
    url,
    fetcher,
    {
      refreshInterval: 3000, // 3s polling for live boards as per spec
      revalidateOnFocus: true,
      dedupingInterval: 1500,
      shouldRetryOnError: (err: any) => err?.status !== 401 && err?.status !== 403,
      ...options,
    }
  );

  const httpStatus: number | null = (error as any)?.status || null;

  return {
    data,
    error,
    httpStatus,
    isAuthError: httpStatus === 401 || httpStatus === 403,
    isLoading,
    isValidating,
    isReconnecting: (!!error && httpStatus !== 401 && httpStatus !== 403) || (isValidating && !data),
    mutate,
  };
}

import { QueryCache, QueryClient, MutationCache } from "@tanstack/react-query";
import { isUnauthorized } from "./api";

function onAuthError(err: unknown) {
  if (isUnauthorized(err) && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
    window.location.replace("/login");
  }
}

function make() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: onAuthError }),
    mutationCache: new MutationCache({ onError: onAuthError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, err) => !isUnauthorized(err) && count < 2,
        refetchOnWindowFocus: false,
      },
    },
  });
}

let browserClient: QueryClient | null = null;

export function getQueryClient() {
  if (typeof window === "undefined") return make();
  browserClient ??= make();
  return browserClient;
}

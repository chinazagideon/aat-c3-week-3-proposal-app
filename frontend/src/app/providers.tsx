"use client";

import { QueryClient, QueryClientProvider, useIsMutating } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";

/** While a change is being saved, controls that are off show "working" instead of "not allowed". See globals.css. */
function BusyCursor() {
  const busy = useIsMutating() > 0;
  useEffect(() => {
    document.documentElement.toggleAttribute("data-busy", busy);
  }, [busy]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (count, error) =>
              count < 2 && (!(error instanceof ApiError) || error.status >= 500),
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <BusyCursor />
      {children}
    </QueryClientProvider>
  );
}

"use client";

import { useEffect, useState } from "react";

export function useFetch<T>(url: string | null, keepPreviousData = true): {
  data: T | null;
  loading: boolean;
  error: string | null;
} {
  const [data, setData] = useState<T | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    // Resetting loading/error for a new request is the whole point of this effect;
    // there's no external system to defer to first.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetch(url)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        setResolvedUrl(url);
        if (json?.error) setError(json.error);
        else setData(json);
      })
      .catch((e) => {
        if (!cancelled) {
          setResolvedUrl(url);
          setError(String(e));
        }
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [url]);

  const changed = url !== resolvedUrl;
  return {
    data: !url || (!keepPreviousData && (changed || error)) ? null : data,
    loading: url !== null && (changed || loading),
    error: changed ? null : error,
  };
}

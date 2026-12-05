export function startSequentialPolling(poll: () => Promise<void>, intervalMs: number): () => void {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    try {
      await poll();
    } finally {
      if (active) timer = setTimeout(() => void run(), intervalMs);
    }
  };

  void run().catch(() => undefined);

  return () => {
    active = false;
    if (timer !== undefined) clearTimeout(timer);
  };
}

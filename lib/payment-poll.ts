// A single in-flight check, with an absolute deadline even across tab suspension.
export function startPaymentPoll(check: () => Promise<boolean>, onTimeout: () => void) {
    const deadline = Date.now() + 30 * 60_000;
    let delay = 3000;
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;

    function stop() {
        stopped = true;
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", resume);
    }

    function schedule(wait: number) {
        clearTimeout(timer);
        if (stopped || running || document.hidden) return;
        timer = setTimeout(poll, Math.min(wait, Math.max(0, deadline - Date.now())));
    }

    function resume() {
        schedule(0);
    }

    async function poll() {
        if (stopped || running || document.hidden) return;
        if (Date.now() >= deadline) {
            stop();
            onTimeout();
            return;
        }
        running = true;
        try {
            if (await check()) {
                stop();
                return;
            }
        } catch {
            // Network failures use the same bounded backoff.
        } finally {
            running = false;
        }
        delay = Math.min(delay * 2, 60_000);
        schedule(delay);
    }

    document.addEventListener("visibilitychange", resume);
    schedule(delay);
    return stop;
}

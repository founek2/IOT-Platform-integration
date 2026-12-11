import { assertEquals, assertRejects } from "@std/assert";
import { retry } from "./retry.ts";

Deno.test("retry resolves on first success without waiting", async () => {
    let calls = 0;
    const result = await retry(() => {
        calls++;
        return Promise.resolve("ok");
    }, { initialDelay: 10_000 });
    assertEquals(result, "ok");
    assertEquals(calls, 1);
});

Deno.test("retry backs off exponentially up to maxDelay", async () => {
    const delays: number[] = [];
    let calls = 0;
    const result = await retry(() => {
        calls++;
        if (calls < 5) return Promise.reject(new Error("fail"));
        return Promise.resolve(calls);
    }, {
        initialDelay: 1,
        maxDelay: 4,
        onError: (_err, _attempt, nextDelay) => delays.push(nextDelay),
    });
    assertEquals(result, 5);
    assertEquals(delays, [1, 2, 4, 4]);
});

Deno.test("retry stops when the signal is aborted during the delay", async () => {
    const controller = new AbortController();
    let calls = 0;
    const promise = retry(() => {
        calls++;
        return Promise.reject(new Error("fail"));
    }, { initialDelay: 60_000, signal: controller.signal });

    setTimeout(() => controller.abort(new Error("shutdown")), 10);
    await assertRejects(() => promise, Error, "shutdown");
    assertEquals(calls, 1);
});

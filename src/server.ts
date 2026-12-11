import type { FactoryReturn, HealthCheck } from "./types.ts";

const HEALTH_PATH = "/api/devices/health";

/** `getInstances` is read on every request, so devices registered later are included. */
export function startHealthcheckServer(getInstances: () => FactoryReturn[], port = Number(Deno.env.get("PORT") || "8080")) {
    return Deno.serve({ port }, (req) => {
        const url = new URL(req.url);
        if (req.method !== "GET" || url.pathname !== HEALTH_PATH) {
            return new Response("Not found", { status: 404 });
        }

        const checks: HealthCheck[] = getInstances().flatMap((instance) => {
            try {
                return instance.healthCheck();
            } catch {
                return [];
            }
        });

        return Response.json(checks, { status: checks.some((c) => !c.connected) ? 503 : 200 });
    });
}

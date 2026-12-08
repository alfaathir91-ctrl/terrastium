// src/worker/index.ts
var index_default = {
  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/health") {
        return new Response(
          JSON.stringify({ status: "ok", timestamp: Date.now(), version: "M0" }),
          { headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.pathname === "/api/db") {
        const stmt = env.DB.prepare("SELECT 1 AS ok");
        const result = await stmt.bind().all();
        return new Response(JSON.stringify({ ok: result.results[0].ok }), {
          headers: { "Content-Type": "application/json" }
        });
      }
      return new Response("Not Found", { status: 404 });
    }
    return env.ASSETS.fetch(request);
  }
};
export {
  index_default as default
};

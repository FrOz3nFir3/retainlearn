// Loaded first by redis.test.js, before the app reads its settings: the server's Redis connection goes through this
// proxy to the tests' Redis, and the proxy can go silent (keep every connection open and pass nothing on), as a
// connection does when Redis has gone behind Docker's port proxy, or behind a network that drops packets.
import net from "node:net";

const upstream = new URL(process.env.TEST_REDIS_URI ?? "redis://localhost:6379/1");
let silent = false;
const open = new Set();

const proxy = net.createServer((client) => {
  const server = net.connect(Number(upstream.port || 6379), upstream.hostname);
  const pair = { client, server };
  open.add(pair);
  const close = () => {
    open.delete(pair);
    client.destroy();
    server.destroy();
  };
  client.on("data", (data) => !silent && server.write(data));
  server.on("data", (data) => !silent && client.write(data));
  for (const socket of [client, server]) socket.on("error", close).on("close", close);
});
// A fixed port, set before this module finishes: waiting here (top-level await) would let the next imports, the
// settings among them, run first.
const PORT = 6391;
proxy.listen(PORT, "127.0.0.1");
process.env.TEST_REDIS_URI = `redis://127.0.0.1:${PORT}${upstream.pathname}`;

export const silentRedis = {
  goSilent() {
    silent = true;
  },
  // Redis is back: like a restarted Redis, the connections from before are gone.
  comeBack() {
    silent = false;
    for (const { client, server } of open) {
      client.destroy();
      server.destroy();
    }
  },
  close() {
    proxy.close();
  },
};

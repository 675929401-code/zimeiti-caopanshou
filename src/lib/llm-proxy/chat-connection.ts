import { EnvHttpProxyAgent, buildConnector } from "undici";

// A transient reset during the TLS handshake can be recovered without replaying
// the POST. Undici receives a socket only after the handshake succeeds.
export function chatConnector(connect = buildConnector({ timeout: 10_000 })): ReturnType<typeof buildConnector> {
  return (options, callback) => connect(options, (error, socket) => {
    if (!error) return callback(null, socket);
    const code = (error as NodeJS.ErrnoException).code;
    if (options.protocol === "https:" && !options.httpSocket && (code === "ECONNRESET" || code === "UND_ERR_CONNECT_TIMEOUT")) {
      connect(options, callback);
      return;
    }
    callback(error, null);
  });
}

export const chatConnectionOptions = { dispatcher: new EnvHttpProxyAgent({ connect: chatConnector() }) };

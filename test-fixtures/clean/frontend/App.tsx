// Clean frontend: typed, no polling, no hardcoded secrets.
type Config = { retries: number };
const config: Config = { retries: 3 };

export function useRealtimeData() {
  const socket = new WebSocket("wss://api.example.com/ws"); // push, not polling
  socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    return data.items ?? [];
  };
  return config.retries;
}

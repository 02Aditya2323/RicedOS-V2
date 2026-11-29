// AgentTransport for a v86 instance: virtio-console port 1 (guest /dev/hvc1).
export const AGENT_PORT = 1;
const RX_QUEUE = 2 * AGENT_PORT + 2;
export function v86AgentTransport(emulator) {
  return {
    send: (bytes) => emulator.bus.send(`virtio-console${AGENT_PORT}-input-bytes`, bytes),
    listen: (receive) => {
      const handler = (bytes) => receive(new Uint8Array(bytes));
      emulator.add_listener(`virtio-console${AGENT_PORT}-output-bytes`, handler);
      return () => emulator.remove_listener(`virtio-console${AGENT_PORT}-output-bytes`, handler);
    },
    capacity: () => {
      const queue = emulator.v86?.cpu?.devices?.virtio_console?.virtio?.queues?.[RX_QUEUE];
      return queue && queue.is_configured() ? queue.count_requests() : 0;
    },
  };
}

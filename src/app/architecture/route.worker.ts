import type { Box } from '@/components/diagrams/orthogonal-path';
import { createRouter, type Ports } from './routing-grid';

type Request = { boxes: Box[]; ports: Ports[]; visible: number };

self.onmessage = ({
  data: { boxes, ports, visible },
}: MessageEvent<Request>) => {
  const route = createRouter(boxes, ports);
  if (visible) self.postMessage(ports.slice(0, visible).map(route));
  for (let i = visible; i < ports.length; i += 256) {
    self.postMessage(ports.slice(i, i + 256).map(route));
  }
};

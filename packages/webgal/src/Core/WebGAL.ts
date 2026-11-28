import { WebgalCore } from '@/Core/webgalCore';
import { Live2DCore } from '@/Core/live2DCore';

export const WebGAL = new WebgalCore();
export const Live2D = new Live2DCore();

// Embedded Terre preview reads the current scene and source line through this bridge.
if (window.parent !== window) {
  const host = window as Window & { BeifengBridge?: { core: WebgalCore } };
  host.BeifengBridge = { core: WebGAL };
}

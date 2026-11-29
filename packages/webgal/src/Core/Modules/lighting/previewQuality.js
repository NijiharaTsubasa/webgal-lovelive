// Preview quality modes from Beifeng MyGO; the host supplies its Pixi stage.
export function createPreviewQuality(win, stage, offlineHost) {
  let mode = 'off',
    lastScale = 1,
    disposed = false,
    owned = null;
  const modes = ['half', 'quarter', 'legacy', 'extreme'];
  function allowed() {
    try {
      return !!(
        win &&
        !offlineHost &&
        !disposed &&
        !win.__WEBVIDEO_OFFLINE_EXPORT__ &&
        !win.__pwClock &&
        !win.__BFT_PREVIEW &&
        win.parent !== win &&
        win.frameElement?.id === 'gamePreviewIframe' &&
        win.parent.location.origin === win.location.origin &&
        /^#\/game\//.test(win.parent.location.hash) &&
        !win.document.fullscreenElement &&
        !win.parent.document.fullscreenElement
      );
    } catch {
      return false;
    }
  }
  function density() {
    const s = stage(),
      box = s?.currentApp?.view?.getBoundingClientRect?.(),
      w = s?.stageWidth,
      h = s?.stageHeight;
    if (!(box?.width > 0 && box.height > 0 && w > 0 && h > 0)) return 1;
    return Math.min(1, Math.min(box.width / w, box.height / h) * (win.devicePixelRatio || 1));
  }
  // Pure reads: lighting's refresh/status paths call them too.
  function lightingScale() {
    if (!allowed()) return 1;
    if (mode === 'half') return 0.5;
    if (mode === 'quarter') return 0.25;
    if (mode === 'legacy') return density();
    if (mode === 'extreme') return Math.max(0.125, Math.min(0.25, density()));
    return 1;
  }
  function lightingQuality(authored) {
    if (lightingScale() === 1) return authored;
    return mode === 'quarter' || mode === 'extreme'
      ? 'low'
      : mode === 'half' && authored === 'high'
      ? 'balanced'
      : authored;
  }
  function containsModelFigure(target) {
    return stage()?.getFigureObjects?.().some(figure => {
      if (figure.sourceType !== 'gltf' && figure.sourceType !== 'live2d') return false;
      for (let container = figure.pixiContainer; container; container = container.parent) {
        if (container === target) return true;
      }
      return false;
    }) ?? false;
  }
  function restore() {
    const s = owned;
    owned = null;
    if (!s) return;
    if (s.system.roundFrame === s.round) s.system.roundFrame = s.originalRound;
    if (s.system.push === s.push) s.system.push = s.originalPush;
  }
  function install() {
    const system = stage()?.currentApp?.renderer?.filter;
    if (owned?.system !== system) restore();
    if (owned || !system || typeof system.roundFrame !== 'function') return;
    const s = (owned = { system, originalRound: system.roundFrame, originalPush: system.push });
    s.round = function (frame, parentResolution) {
      const result = s.originalRound.apply(this, arguments),
        stack = this.defaultFilterStack,
        capture = stack?.[stack.length - 1],
        resolution = capture?.resolution;
      // Preserve native origin, fitting and transform. Align the extent to the
      // destination grid: GL's ceiled viewport must equal the projection extent.
      if (
        lightingScale() < 1 &&
        Number.isFinite(resolution) &&
        resolution > 0 &&
        Math.abs(resolution - parentResolution) > 1e-6 &&
        !containsModelFigure(capture.target) &&
        frame.width > 0 &&
        frame.height > 0
      ) {
        frame.width = Math.ceil(frame.width * resolution - 0.001) / resolution;
        frame.height = Math.ceil(frame.height * resolution - 0.001) / resolution;
      }
      return result;
    };
    system.roundFrame = s.round;
    if (typeof s.originalPush === 'function') {
      s.push = function (target, filters) {
        const scale = lightingScale();
        // Keep Live2D and glTF on their native compositing grid, including parent filters.
        if (
          scale >= 1 ||
          !['legacy', 'extreme'].includes(mode) ||
          this.roundFrame !== s.round ||
          containsModelFigure(target)
        )
          return s.originalPush.apply(this, arguments);
        const saved = [];
        try {
          for (const filter of filters || [])
            if (Number.isFinite(filter.resolution) && filter.resolution > scale) {
              saved.push([filter, filter.resolution]);
              filter.resolution = scale;
            }
          return s.originalPush.apply(this, arguments);
        } finally {
          for (let i = saved.length - 1; i >= 0; i--) saved[i][0].resolution = saved[i][1];
        }
      };
      system.push = s.push;
    }
  }
  function sync() {
    const scale = lightingScale();
    if (scale < 1) install();
    else restore();
    if (scale !== lastScale) {
      lastScale = scale;
      win?.HermesLighting?.refresh?.();
    }
  }
  function gpu() {
    try {
      const gl = stage()?.currentApp?.renderer.gl;
      if (!gl) return '等待预览就绪';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    } catch {
      return '设备信息不可用';
    }
  }
  function status() {
    sync();
    return {
      mode,
      active: lightingScale() !== 1,
      scale: lightingScale(),
      scope: ['legacy', 'extreme'].includes(mode) ? 'effect-captures' : 'lighting',
      rendererResolution: stage()?.currentApp?.renderer.resolution ?? 1,
      gpu: gpu(),
    };
  }
  function setMode(value) {
    mode = allowed() && modes.includes(value) ? value : 'off';
    sync();
    const state = status();
    win?.dispatchEvent(new win.CustomEvent('beifeng-preview-quality', { detail: state }));
    return state;
  }
  function dispose() {
    mode = 'off';
    sync();
    disposed = true;
    restore();
  }
  return { setMode, status, lightingScale, lightingQuality, dispose };
}

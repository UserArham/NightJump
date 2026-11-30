  /* =========================================================
       DISPLAY MODES
    ========================================================= */
    function updateDisplayModeUI() {
      const modes = [
        [arcadeButton, 'arcade'],
        [widescreenButton, 'widescreen'],
        [fullscreenButton, 'fullscreen']
      ];
      for (const [button, mode] of modes) {
        const active = displayMode === mode;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      }
    }

    function scaleWorldCoordinates(fromWidth, toWidth) {
      if (!Number.isFinite(fromWidth) || fromWidth <= 0 || !Number.isFinite(toWidth) || toWidth <= 0) return;
      const ratio = toWidth / fromWidth;
      if (Math.abs(ratio - 1) < 0.0001) return;
      // Scale positions, not velocities or sprite dimensions. Scaling velocities
      // made movement accelerate dramatically when entering a wide viewport.
      player.x *= ratio;
      for (const group of layers.values()) {
        for (const platform of group) {
          platform.x *= ratio;
        }
      }
      for (const particle of particles) particle.x *= ratio;
    }

    function resizeGameCanvas() {
      // Measure the canvas itself, not the outer container: the latter includes
      // borders in Arcade/Widescreen but not in Fullscreen.
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const scale = rect.height / HEIGHT;
      const newWidth = rect.width / scale;
      if (!Number.isFinite(newWidth) || newWidth <= 0) return;

      // Keep the existing scene proportionally positioned when the viewport changes.
      scaleWorldCoordinates(WIDTH, newWidth);
      WIDTH = newWidth;

      const ground = layers.get(0);
      if (ground && ground.length) {
        ground[0].x = 0;
        ground[0].w = WIDTH;
      }

      const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
      const pixelHeight = Math.max(1, Math.round(rect.height * dpr));

      // Assigning canvas dimensions clears its bitmap and resets its context state.
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      draw();
    }

    function setDisplayMode(mode) {
      displayMode = mode;
      gameContainer.classList.remove('widescreen', 'fullscreen');
      if (mode === 'widescreen') gameContainer.classList.add('widescreen');
      if (mode === 'fullscreen') gameContainer.classList.add('fullscreen');
      updateDisplayModeUI();
      requestAnimationFrame(() => {
        resizeGameCanvas();
        // Save after WIDTH and the scene coordinates match the new viewport.
        saveProgress();
      });
    }

    function chooseDisplayMode(mode) {
      if (mode !== 'fullscreen' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setDisplayMode(mode);
    }

    arcadeButton.addEventListener('click', () => chooseDisplayMode('arcade'));
    widescreenButton.addEventListener('click', () => chooseDisplayMode('widescreen'));
    fullscreenButton.addEventListener('click', async () => {
      try {
        // Request fullscreen directly from the click gesture, then measure the
        // real fullscreen viewport after the browser has switched layouts.
        if (!document.fullscreenElement && gameContainer.requestFullscreen) {
          await gameContainer.requestFullscreen();
        }
      } catch (error) {
        console.warn('Fullscreen API unavailable; using viewport-fit mode:', error);
      }
      setDisplayMode('fullscreen');
      requestAnimationFrame(resizeGameCanvas);
    });

    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement === gameContainer) {
        setDisplayMode('fullscreen');
      } else if (!document.fullscreenElement && displayMode === 'fullscreen') {
        setDisplayMode('arcade');
      }
    });

    window.addEventListener('resize', resizeGameCanvas);
    if ('ResizeObserver' in window) {
      const resizeObserver = new ResizeObserver(resizeGameCanvas);
      resizeObserver.observe(gameContainer);
    }

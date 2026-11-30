 /* =========================================================
       ELEMENTS AND CONSTANTS
    ========================================================= */
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const gameContainer = document.getElementById('game-container');
    const heightDisplay = document.getElementById('height-display');
    const zoneBadge = document.getElementById('zone-badge');
    const modeBadge = document.getElementById('mode-badge');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlay-title');
    const overlayMessage = document.getElementById('overlay-message');
    const startButton = document.getElementById('start-btn');
    const continueButton = document.getElementById('continue-btn');
    const saveStatus = document.getElementById('save-status');
    const worldSwitchButton = document.getElementById('world-switch');
    const worldNameDisplay = document.getElementById('world-name');
    const infiniteButton = document.getElementById('infinite-mode-button');
    const backButton = document.getElementById('back-button');
    const arcadeButton = document.getElementById('arcade-mode');
    const widescreenButton = document.getElementById('widescreen-mode');
    const fullscreenButton = document.getElementById('fullscreen-mode');
    const levelButtons = [...document.querySelectorAll('.level')];

    const BASE_WIDTH = 420;
    const HEIGHT = 700;
    const PIXELS_PER_METER = 10;
    const LAYER_HEIGHT = 110;
    const END_METERS = 100000000;
    const GRAVITY = 0.36;
    const JUMP = 10.5;
    const LEVELS = [100, 200, 500, 1000, 7000, 20000];

    let WIDTH = BASE_WIDTH;
    const keys = { left: false, right: false };

    const player = {
      x: 192, altitude: 0, w: 36, h: 40,
      vx: 0, vy: JUMP, facing: 1, power: null, timer: 0
    };

    let running = false;
    let cameraBottom = 0;
    let maxAltitude = 0;
    let layers = new Map();
    let particles = [];
    let frame = 0;
    let currentWorld = 'Tokyo';
    let displayMode = 'arcade';

    let gameMode = 'level'; // 'level' or 'infinite'
    let selectedLevelIndex = 0;
    let completedLevels = Array(LEVELS.length).fill(false);
    let savedDB = null;
    let savedRun = null;
    let completionTimer = null;
    let pendingNextLevel = null;
    let startButtonAction = 'level';
    let animationFrameId = null;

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

    /* =========================================================
       WORLD AND LEVEL SELECTION
    ========================================================= */
    function updateWorldUI() {
      worldNameDisplay.textContent = currentWorld.toUpperCase();
      worldSwitchButton.textContent = currentWorld === 'Tokyo' ? 'Switch to Seoul' : 'Switch to Tokyo';
    }

    function switchWorld() {
      currentWorld = currentWorld === 'Tokyo' ? 'Seoul' : 'Tokyo';
      updateWorldUI();
      draw();
      saveProgress();
    }
    worldSwitchButton.addEventListener('click', switchWorld);

    function getHighestUnlockedIndex() {
      let highest = 0;
      for (let i = 0; i < completedLevels.length; i++) {
        if (completedLevels[i]) highest = Math.min(i + 1, LEVELS.length - 1);
        else break;
      }
      return highest;
    }

    function updateLevels() {
      const highestUnlocked = getHighestUnlockedIndex();
      levelButtons.forEach((button, index) => {
        const completed = Boolean(completedLevels[index]);
        const unlocked = index <= highestUnlocked;
        const selected = gameMode === 'level' && selectedLevelIndex === index;
        button.disabled = !unlocked;
        button.classList.toggle('completed', completed);
        button.classList.toggle('selected', selected);
        const label = button.querySelector('span:first-child');
        const status = button.querySelector('.level-status');
        label.textContent = `Reach ${LEVELS[index]}m`;
        status.textContent = completed ? '🏆' : unlocked ? '▶' : '🔒';
        button.setAttribute('aria-label', `Level ${index + 1}: reach ${LEVELS[index]} meters${completed ? ', trophy earned' : unlocked ? ', unlocked' : ', locked'}`);
      });
      infiniteButton.classList.toggle('active', gameMode === 'infinite');
    }

    function cancelCompletionTimer() {
      if (completionTimer !== null) {
        clearTimeout(completionTimer);
        completionTimer = null;
      }
      pendingNextLevel = null;
    }

    levelButtons.forEach((button, index) => {
      button.addEventListener('click', () => {
        if (index > getHighestUnlockedIndex()) return;
        startLevel(index);
      });
    });

    infiniteButton.addEventListener('click', startInfiniteMode);

    /* =========================================================
       INDEXEDDB SAVE / LOAD
    ========================================================= */
    function openSaveDB() {
      return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        const request = indexedDB.open('tcms-jump', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('saves')) {
            request.result.createObjectStore('saves');
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Database is blocked'));
      });
    }

    function readSave() {
      return new Promise((resolve, reject) => {
        const request = savedDB.transaction('saves', 'readonly').objectStore('saves').get('progress');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }

    function buildSaveData() {
      return {
        version: 2,
        completedLevels: [...completedLevels],
        selectedLevelIndex,
        currentWorld,
        gameMode,
        displayMode,
        run: running ? captureCurrentRun() : savedRun
      };
    }

    function captureCurrentRun() {
      return {
        player: { ...player },
        cameraBottom,
        maxAltitude,
        layers: Array.from(layers.entries()),
        particles: particles.slice(-100),
        frame,
        worldWidth: WIDTH,
        gameMode,
        selectedLevelIndex
      };
    }

    function saveProgress() {
      if (!savedDB) return;
      try {
        const tx = savedDB.transaction('saves', 'readwrite');
        tx.objectStore('saves').put(buildSaveData(), 'progress');
        tx.onerror = () => {
          saveStatus.textContent = 'Could not save progress on this device.';
        };
      } catch (error) {
        saveStatus.textContent = 'Could not save progress on this device.';
      }
    }

    async function loadProgress() {
      try {
        savedDB = await openSaveDB();
        savedDB.onversionchange = () => {
          savedDB.close();
          savedDB = null;
        };
        const saved = await readSave();
        if (saved && Array.isArray(saved.completedLevels)) {
          completedLevels = LEVELS.map((_, i) => Boolean(saved.completedLevels[i]));
          selectedLevelIndex = Math.min(Math.max(0, Number(saved.selectedLevelIndex) || 0), LEVELS.length - 1);
          currentWorld = saved.currentWorld === 'Seoul' ? 'Seoul' : 'Tokyo';
          if (saved.run && saved.run.player && Array.isArray(saved.run.layers)) {
            savedRun = saved.run;
            continueButton.hidden = false;
          }
          saveStatus.textContent = `Trophies earned: ${completedLevels.filter(Boolean).length}/${LEVELS.length}`;
        } else if (saved && saved.version === 1 && saved.player && Array.isArray(saved.layers)) {
          // Compatibility with the earlier NightJump save format.
          savedRun = {
            player: saved.player,
            cameraBottom: saved.cameraBottom || 0,
            maxAltitude: saved.maxAltitude || 0,
            layers: saved.layers,
            particles: [],
            frame: saved.frame || 0,
            worldWidth: saved.worldWidth || BASE_WIDTH,
            gameMode: 'infinite',
            selectedLevelIndex: 0
          };
          currentWorld = saved.currentWorld === 'Seoul' ? 'Seoul' : 'Tokyo';
          continueButton.hidden = false;
          saveStatus.textContent = `Previous save found: ${formatAltitude(saved.maxAltitude || 0)}`;
        } else {
          saveStatus.textContent = 'Trophies and progress save automatically on this device.';
        }
      } catch (error) {
        savedDB = null;
        saveStatus.textContent = 'Saving is unavailable on this device.';
      }
      startButton.disabled = false;
      startButtonAction = 'level';
      startButton.textContent = `Play Level ${selectedLevelIndex + 1}`;
      updateWorldUI();
      updateLevels();
      resizeGameCanvas();
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveProgress();
    });
    window.addEventListener('pagehide', saveProgress);

    /* =========================================================
       ALTITUDE / ZONES
    ========================================================= */
    function zoneAt(meters) {
      if (meters >= END_METERS) return 'The End';
      if (meters >= 10000000) return 'The Void';
      if (meters >= 1000000) return 'Space';
      if (meters >= 10000) return 'Sky';
      if (meters >= 5000) return 'Beneath The Clouds';
      return 'Ground';
    }

    function formatAltitude(meters) {
      if (meters >= 1000000) return `${(meters / 1000000).toFixed(2)} Mm`;
      if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
      return `${Math.floor(meters)} m`;
    }

    function updateModeBadge() {
      modeBadge.textContent = gameMode === 'infinite' ? 'INFINITE' : `LEVEL ${selectedLevelIndex + 1} · ${LEVELS[selectedLevelIndex]}m`;
    }

    /* =========================================================
       INPUT
    ========================================================= */
    function setKey(event, pressed) {
      if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
        keys.left = pressed;
        event.preventDefault();
      }
      if (event.code === 'ArrowRight' || event.code === 'KeyD') {
        keys.right = pressed;
        event.preventDefault();
      }
    }
    window.addEventListener('keydown', event => setKey(event, true));
    window.addEventListener('keyup', event => setKey(event, false));
    window.addEventListener('blur', () => {
      keys.left = false;
      keys.right = false;
    });

    for (const [id, direction] of [['left-btn', 'left'], ['right-btn', 'right']]) {
      const button = document.getElementById(id);
      button.addEventListener('pointerdown', event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        keys[direction] = true;
      });
      button.addEventListener('pointerup', () => { keys[direction] = false; });
      button.addEventListener('pointercancel', () => { keys[direction] = false; });
      button.addEventListener('lostpointercapture', () => { keys[direction] = false; });
    }

    /* =========================================================
       PLATFORM GENERATION
    ========================================================= */
    function makePlatform(altitude, x, zone) {
      let type = 'normal';
      const roll = Math.random();
      if (zone !== 'Ground') {
        if (roll < 0.20) type = 'slow_move';
        else if (roll < 0.40) type = 'slow_crack';
        else if (zone !== 'Beneath The Clouds' && roll < 0.55) type = 'fast_move';
        else if (zone !== 'Beneath The Clouds' && roll < 0.70) type = 'fast_crack';
        else if ((zone === 'Space' || zone === 'The Void') && roll < 0.78) type = 'insta_crack';
      }
      const glitched = zone === 'The Void' && Math.random() < 0.22;
      const fake = zone === 'The Void' && Math.random() < 0.16;
      const itemRoll = Math.random();
      let item = null;
      if (itemRoll < 1 / 25) item = 'spring';
      else if (zone !== 'Ground' && itemRoll < 1 / 25 + 1 / 50) item = 'jetpack';
      else if ((zone === 'Space' || zone === 'The Void') && itemRoll < 1 / 25 + 1 / 50 + 1 / 100) item = 'rocket';
      const speed = type === 'slow_move' ? 1.4 : type === 'fast_move' ? 3.8 : 0;
      return {
        altitude, x, w: 72, type,
        vx: glitched ? 0 : speed * (Math.random() < 0.5 ? -1 : 1),
        glitched, fake, item, itemX: 20,
        broken: false, crackTimer: 0
      };
    }

    function maintainLayers() {
      const low = Math.max(1, Math.floor((cameraBottom - 500) / LAYER_HEIGHT));
      const high = Math.ceil((cameraBottom + HEIGHT + 500) / LAYER_HEIGHT);
      for (const index of layers.keys()) {
        if (index !== 0 && (index < low || index > high)) layers.delete(index);
      }
      for (let i = low; i <= high; i++) {
        if (layers.has(i)) continue;
        const altitude = i * LAYER_HEIGHT;
        const zone = zoneAt(altitude / PIXELS_PER_METER);
        const maxX = Math.max(1, WIDTH - 72);
        const x = Math.random() * maxX;
        const group = [makePlatform(altitude, x, zone)];
        if (Math.random() < 0.15) {
          const secondX = (x + 130 + Math.random() * 100) % maxX;
          group.push(makePlatform(altitude, secondX, zone));
        }
        layers.set(i, group);
      }
    }

    /* =========================================================
       GAME START / MENU / BACK
    ========================================================= */
    function resetRun() {
      running = true;
      cameraBottom = 0;
      maxAltitude = 0;
      frame = 0;
      keys.left = false;
      keys.right = false;
      particles = [];
      layers = new Map();
      Object.assign(player, {
        x: WIDTH / 2 - 18,
        altitude: 0,
        vx: 0,
        vy: JUMP,
        facing: 1,
        power: null,
        timer: 0
      });
      layers.set(0, [{
        altitude: 0, x: 0, w: WIDTH, type: 'normal', vx: 0,
        glitched: false, fake: false, item: null,
        broken: false, crackTimer: 0
      }]);
      maintainLayers();
      heightDisplay.textContent = '0 m';
      zoneBadge.textContent = 'Ground';
      updateModeBadge();
      gameContainer.classList.add('playing');
      overlay.classList.add('hidden');
      startGameLoop();
      saveProgress();
    }

    function startLevel(index) {
      if (index < 0 || index >= LEVELS.length || index > getHighestUnlockedIndex()) return;
      cancelCompletionTimer();
      selectedLevelIndex = index;
      gameMode = 'level';
      startButtonAction = 'level';
      savedRun = null;
      continueButton.hidden = true;
      updateLevels();
      resetRun();
    }

    function startInfiniteMode() {
      cancelCompletionTimer();
      gameMode = 'infinite';
      startButtonAction = 'level';
      savedRun = null;
      continueButton.hidden = true;
      updateLevels();
      resetRun();
    }

    function resumeSavedRun() {
      if (!savedRun) return;
      cancelCompletionTimer();
      const run = savedRun;
      savedRun = null;
      running = true;
      gameMode = run.gameMode === 'infinite' ? 'infinite' : 'level';
      selectedLevelIndex = Number.isInteger(run.selectedLevelIndex) ? Math.max(0, Math.min(LEVELS.length - 1, run.selectedLevelIndex)) : selectedLevelIndex;
      startButtonAction = 'level';
      Object.assign(player, run.player);
      cameraBottom = Number(run.cameraBottom) || 0;
      maxAltitude = Number(run.maxAltitude) || 0;
      layers = new Map(run.layers);
      particles = Array.isArray(run.particles) ? run.particles : [];
      frame = Number(run.frame) || 0;
      const oldWidth = Number(run.worldWidth) || BASE_WIDTH;
      scaleWorldCoordinates(oldWidth, WIDTH);
      const ground = layers.get(0);
      if (ground && ground.length) { ground[0].x = 0; ground[0].w = WIDTH; }
      continueButton.hidden = true;
      gameContainer.classList.add('playing');
      overlay.classList.add('hidden');
      updateModeBadge();
      updateLevels();
      startGameLoop();
      saveProgress();
    }

    function showMenu() {
      cancelCompletionTimer();
      if (running) {
        savedRun = captureCurrentRun();
        saveProgress();
      }
      running = false;
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      keys.left = false;
      keys.right = false;
      gameContainer.classList.remove('playing');
      overlay.classList.remove('hidden');
      overlayTitle.textContent = 'NightJump';
      overlayTitle.classList.remove('trophy-title');
      overlayMessage.innerHTML = 'Choose a level to play, or try Infinite Mode for nonstop climbing.<br>Move with A / D, the arrow keys, or the touch buttons.';
      startButtonAction = 'level';
      startButton.textContent = `Play Level ${selectedLevelIndex + 1}`;
      startButton.hidden = false;
      continueButton.hidden = !savedRun;
      saveStatus.textContent = `Trophies earned: ${completedLevels.filter(Boolean).length}/${LEVELS.length}`;
      updateLevels();
      draw();
    }

    backButton.addEventListener('click', showMenu);
    startButton.addEventListener('click', () => {
      if (startButtonAction === 'next' && pendingNextLevel !== null) {
        startLevel(pendingNextLevel);
      } else if (startButtonAction === 'infinite') {
        startInfiniteMode();
      } else if (startButtonAction === 'menu') {
        showMenu();
      } else {
        startLevel(selectedLevelIndex);
      }
    });
    continueButton.addEventListener('click', resumeSavedRun);

    /* =========================================================
       LEVEL COMPLETION AND TROPHIES
    ========================================================= */
    function completeCurrentLevel() {
      if (!running || gameMode !== 'level') return;
      running = false;
      keys.left = false;
      keys.right = false;
      completedLevels[selectedLevelIndex] = true;
      const completedIndex = selectedLevelIndex;
      const nextIndex = completedIndex + 1;
      pendingNextLevel = nextIndex < LEVELS.length ? nextIndex : null;
      updateLevels();
      overlay.classList.remove('hidden');
      overlayTitle.textContent = '🏆 TROPHY EARNED!';
      overlayTitle.classList.add('trophy-title');
      overlayMessage.textContent = `Amazing! You reached ${LEVELS[completedIndex]}m and completed Level ${completedIndex + 1}.`;
      saveStatus.textContent = pendingNextLevel !== null
        ? `Level ${nextIndex + 1} will start automatically. You can also choose any unlocked previous level.`
        : 'You completed every level! Infinite Mode is ready for you.';
      startButton.hidden = false;
      startButtonAction = pendingNextLevel !== null ? 'next' : 'infinite';
      startButton.textContent = pendingNextLevel !== null ? `Next Level ${nextIndex + 1} →` : 'Play Infinite Mode';
      continueButton.hidden = true;
      saveProgress();
      draw();

      if (pendingNextLevel !== null) {
        const expectedNext = pendingNextLevel;
        completionTimer = setTimeout(() => {
          completionTimer = null;
          if (pendingNextLevel === expectedNext && !running) startLevel(expectedNext);
        }, 2600);
      } else {
        completionTimer = setTimeout(() => {
          completionTimer = null;
          if (!running && startButtonAction === 'infinite') {
            startInfiniteMode();
          }
        }, 2600);
      }
    }

    /* =========================================================
       CAMERA AND PARTICLES
    ========================================================= */
    function screenY(altitude) {
      return HEIGHT - (altitude - cameraBottom);
    }

    function exhaust(color, downward) {
      for (let i = 0; i < 2; i++) {
        particles.push({
          x: player.x + player.w / 2 + (Math.random() - 0.5) * 12,
          altitude: player.altitude + (downward ? player.h : 0),
          vx: (Math.random() - 0.5) * 2,
          vy: (downward ? 1 : -1) * (2 + Math.random() * 3),
          life: 1,
          color
        });
      }
    }

    /* =========================================================
       UPDATE GAME
    ========================================================= */
    function update() {
      frame++;
      // Keep the same on-screen movement speed in portrait, widescreen and fullscreen.
      const moveSpeed = 6.2;
      if (keys.left !== keys.right) {
        player.vx = keys.left ? -moveSpeed : moveSpeed;
        player.facing = keys.left ? -1 : 1;
      } else {
        player.vx *= 0.8;
      }

      player.x += player.vx;
      if (player.x + player.w < 0) player.x = WIDTH;
      if (player.x > WIDTH) player.x = -player.w;

      const previousAltitude = player.altitude;

      if (player.power) {
        const inverted = player.power.startsWith('glitched_');
        const rocket = player.power.endsWith('rocket');
        player.vy = (inverted ? -1 : 1) * (rocket ? 26 : 16.5);
        exhaust(rocket ? '#ef233c' : '#ff9f1c', inverted);
        if (--player.timer <= 0) player.power = null;
      } else {
        player.vy = Math.max(-20, player.vy - GRAVITY);
      }

      player.altitude += player.vy;
      let landing = null;

      for (const group of layers.values()) {
        for (const p of group) {
          if (p.broken) continue;
          p.x += p.vx;
          if (p.x < 0 || p.x + p.w > WIDTH) {
            p.x = Math.max(0, Math.min(WIDTH - p.w, p.x));
            p.vx *= -1;
          }
          if (p.crackTimer > 0 && --p.crackTimer === 0) {
            p.broken = true;
            continue;
          }
          if (p.fake) continue;

          const horizontallyOverlapping = player.x + player.w - 6 > p.x && player.x + 6 < p.x + p.w;

          if (p.item && p.item !== 'spring' &&
              player.x < p.x + p.itemX + 20 &&
              player.x + player.w > p.x + p.itemX &&
              player.altitude < p.altitude + 24 &&
              player.altitude + player.h > p.altitude) {
            player.power = (p.glitched ? 'glitched_' : '') + p.item;
            player.timer = p.item === 'rocket' ? 210 : 150;
            p.item = null;
          }

          if (player.vy < 0 && (!player.power || player.power.startsWith('glitched_')) &&
              horizontallyOverlapping && previousAltitude >= p.altitude &&
              player.altitude <= p.altitude && (!landing || p.altitude > landing.altitude)) {
            landing = p;
          }
        }
      }

      if (landing) {
        player.altitude = landing.altitude;
        player.power = null;
        player.vy = JUMP;

        if (landing.item === 'spring' &&
            player.x + player.w > landing.x + landing.itemX &&
            player.x < landing.x + landing.itemX + 20) {
          player.vy = landing.glitched ? -17.5 : 17.5;
          landing.item = null;
          if (landing.glitched) player.altitude -= 1;
        }

        if (!landing.glitched && landing.type.includes('crack') && !landing.crackTimer) {
          if (landing.type === 'insta_crack') landing.broken = true;
          else landing.crackTimer = landing.type === 'slow_crack' ? 55 : 14;
        }
      }

      if (player.altitude < 0) {
        player.altitude = 0;
        player.vy = JUMP;
        player.power = null;
      }

      maxAltitude = Math.max(maxAltitude, player.altitude / PIXELS_PER_METER);
      heightDisplay.textContent = formatAltitude(maxAltitude);
      zoneBadge.textContent = zoneAt(player.altitude / PIXELS_PER_METER);

      if (gameMode === 'level' && maxAltitude >= LEVELS[selectedLevelIndex]) {
        completeCurrentLevel();
        return;
      }

      // Infinite Mode deliberately has no level cap or automatic ending.
      const targetBottom = Math.max(0, player.altitude - HEIGHT * 0.48);
      cameraBottom = targetBottom;
      maintainLayers();

      for (const p of particles) {
        p.x += p.vx;
        p.altitude += p.vy;
        p.life -= 0.04;
      }
      particles = particles.filter(p => p.life > 0);
    }

    /* =========================================================
       BACKGROUND ART
    ========================================================= */
    function drawNightCity() {
      const isTokyo = currentWorld === 'Tokyo';
      const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      if (isTokyo) {
        sky.addColorStop(0, '#050817');
        sky.addColorStop(0.58, '#101a38');
        sky.addColorStop(1, '#241b3d');
      } else {
        sky.addColorStop(0, '#070b1b');
        sky.addColorStop(0.58, '#151d3b');
        sky.addColorStop(1, '#292044');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      ctx.save();
      ctx.scale(WIDTH / 420, 1);
      const moonX = isTokyo ? 330 : 90;
      const moonY = 115;
      const moonGlow = ctx.createRadialGradient(moonX, moonY, 3, moonX, moonY, 65);
      moonGlow.addColorStop(0, '#d7e7ff55');
      moonGlow.addColorStop(1, '#d7e7ff00');
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e6edff';
      ctx.beginPath();
      ctx.arc(moonX, moonY, 17, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 100; i++) {
        const x = (i * 173 + 29) % 420;
        const y = (i * 251 + 17) % 430;
        const twinkle = 0.45 + ((i + Math.floor(frame / 18)) % 5) * 0.1;
        ctx.globalAlpha = twinkle;
        ctx.fillStyle = i % 7 === 0 ? '#ffd58a' : '#ffffff';
        ctx.fillRect(x, y, i % 9 === 0 ? 2 : 1.4, i % 9 === 0 ? 2 : 1.4);
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = isTokyo ? '#111a35' : '#17203b';
      for (let i = 0; i < 18; i++) {
        const x = i * 25 - 3;
        const buildingHeight = 65 + ((i * 53 + (isTokyo ? 19 : 41)) % 125);
        const width = 22 + (i % 3) * 3;
        const y = HEIGHT - 30 - buildingHeight;
        ctx.fillRect(x, y, width, buildingHeight);
        for (let wy = y + 10; wy < HEIGHT - 38; wy += 15) {
          for (let wx = x + 5; wx < x + width - 3; wx += 9) {
            const lit = (i * 7 + Math.floor(wy / 15) * 3 + Math.floor(wx / 9)) % 4;
            if (lit === 0 || lit === 1) {
              ctx.fillStyle = lit === 0 ? '#ffc96c' : (isTokyo ? '#62cfff' : '#8aa7ff');
              ctx.fillRect(wx, wy, 3, 6);
            }
          }
        }
        ctx.fillStyle = isTokyo ? '#111a35' : '#17203b';
      }

      const foreground = isTokyo ? '#080f25' : '#0e1730';
      const blocks = [
        [0, 565, 58, 120], [51, 525, 48, 160], [96, 585, 52, 100],
        [145, 540, 60, 145], [202, 575, 50, 110], [248, 530, 58, 155],
        [303, 570, 54, 115], [353, 535, 72, 150]
      ];
      ctx.fillStyle = foreground;
      for (const [x, y, w, h] of blocks) ctx.fillRect(x, y, w, h);
      for (let i = 0; i < blocks.length; i++) {
        const [x, y, w, h] = blocks[i];
        for (let wy = y + 13; wy < y + h - 8; wy += 19) {
          for (let wx = x + 8; wx < x + w - 5; wx += 14) {
            if ((i * 5 + Math.floor(wy / 19) + Math.floor(wx / 14)) % 3 !== 0) {
              ctx.fillStyle = (i + Math.floor(wy / 19)) % 2 === 0 ? '#ffc76a' : '#53bde9';
              ctx.fillRect(wx, wy, 5, 8);
            }
          }
        }
      }

      if (isTokyo) {
        ctx.fillStyle = '#ef654f';
        ctx.beginPath();
        ctx.moveTo(320, HEIGHT - 28);
        ctx.lineTo(342, HEIGHT - 205);
        ctx.lineTo(364, HEIGHT - 28);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f6e5c9';
        ctx.fillRect(333, HEIGHT - 153, 18, 5);
        ctx.fillRect(329, HEIGHT - 112, 26, 5);
        ctx.fillStyle = '#e8f2ff';
        ctx.fillRect(340, HEIGHT - 225, 4, 20);
      } else {
        ctx.fillStyle = '#b8c7df';
        ctx.fillRect(316, HEIGHT - 155, 7, 125);
        ctx.fillStyle = '#e9b8a0';
        ctx.fillRect(306, HEIGHT - 169, 27, 17);
        ctx.fillStyle = '#d8e5ff';
        ctx.fillRect(312, HEIGHT - 179, 15, 10);
        ctx.fillStyle = '#ff6b82';
        ctx.fillRect(318, HEIGHT - 190, 3, 11);
      }

      ctx.save();
      ctx.shadowBlur = 13;
      ctx.shadowColor = isTokyo ? '#ff398b' : '#688aff';
      ctx.fillStyle = isTokyo ? '#ff78b0' : '#9bb5ff';
      ctx.font = 'bold 15px system-ui';
      ctx.textAlign = 'left';
      ctx.fillText(isTokyo ? 'TOKYO' : 'SEOUL', 14, 505);
      ctx.restore();
      ctx.fillStyle = '#080b18';
      ctx.fillRect(0, HEIGHT - 25, 420, 25);
      ctx.fillStyle = isTokyo ? '#ff477c' : '#648dff';
      ctx.globalAlpha = 0.35;
      ctx.fillRect(0, HEIGHT - 26, 420, 2);
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    function drawBackground() {
      const zone = zoneAt(player.altitude / PIXELS_PER_METER);
      if (zone === 'Ground') {
        drawNightCity();
        return;
      }
      const palettes = {
        'Beneath The Clouds': ['#243c68', '#8196bc'],
        'Sky': ['#1452a3', '#7bbbf0'],
        'Space': ['#080d27', '#281e52'],
        'The Void': ['#120319', '#390b40'],
        'The End': ['#09091a', '#281e52']
      };
      const colors = palettes[zone] || palettes.Space;
      const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      gradient.addColorStop(0, colors[0]);
      gradient.addColorStop(1, colors[1]);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      if (zone === 'Beneath The Clouds' || zone === 'Sky') {
        ctx.fillStyle = zone === 'Sky' ? '#ffffff55' : '#ffffffaa';
        for (let i = 0; i < Math.max(9, Math.floor(WIDTH / 46)); i++) {
          const x = (i * 137 + 30) % WIDTH;
          const y = ((i * 119 + cameraBottom * 0.25) % (HEIGHT + 100)) - 50;
          ctx.beginPath();
          ctx.ellipse(x, y, 38 + (i % 3) * 9, 12, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        for (let i = 0; i < 80; i++) {
          const x = (i * 173 + 29) % WIDTH;
          const y = (i * 251 + cameraBottom * 0.08) % HEIGHT;
          ctx.fillStyle = i % 5 === 0 ? '#ffcd75' : '#ffffffaa';
          ctx.fillRect(x, y, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
        }
        if (zone === 'The Void') {
          for (let i = 0; i < 12; i++) {
            ctx.fillStyle = i % 2 ? '#ff00b833' : '#00ffff33';
            ctx.fillRect(
              (i * 97 + frame * (i % 3 + 1)) % WIDTH,
              (i * 67 + Math.floor(frame / 4) * 7) % HEIGHT,
              20 + i * 4,
              2 + i % 3
            );
          }
        }
      }
    }

    /* =========================================================
       DRAW ITEMS, PLATFORMS, PLAYER
    ========================================================= */
    function drawItem(x, y, item, glitched) {
      ctx.save();
      if (glitched) { ctx.shadowColor = '#ff00ff'; ctx.shadowBlur = 10; }
      if (item === 'spring') {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + 2, y);
        ctx.lineTo(x + 16, y - 5);
        ctx.lineTo(x + 2, y - 10);
        ctx.lineTo(x + 16, y - 14);
        ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(x, y - 18, 20, 4);
      } else if (item === 'jetpack') {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(x + 2, y - 20, 7, 18);
        ctx.fillRect(x + 11, y - 20, 7, 18);
        ctx.fillStyle = '#334155';
        ctx.fillRect(x + 2, y - 14, 16, 4);
      } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(x + 4, y - 22, 12, 20);
        ctx.fillStyle = '#ef233c';
        ctx.beginPath();
        ctx.moveTo(x + 4, y - 22);
        ctx.lineTo(x + 10, y - 32);
        ctx.lineTo(x + 16, y - 22);
        ctx.fill();
      }
      ctx.restore();
    }

    function drawPlatforms() {
      const colors = {
        normal: '#38b764', slow_move: '#3b82f6', fast_move: '#8b5cf6',
        slow_crack: '#eab308', fast_crack: '#ef4444', insta_crack: '#f8fafc'
      };
      for (const group of layers.values()) {
        for (const p of group) {
          const y = screenY(p.altitude);
          if (p.broken || y < -40 || y > HEIGHT + 30) continue;
          ctx.save();
          const x = p.x + (p.crackTimer ? (Math.random() - 0.5) * 5 : 0);
          ctx.fillStyle = p.fake ? '#db4dff' : colors[p.type];
          if (p.glitched || p.fake) { ctx.shadowColor = '#ff00ff'; ctx.shadowBlur = 9; }
          ctx.beginPath();
          ctx.roundRect(x, y, p.w, 15, 6);
          ctx.fill();
          ctx.strokeStyle = '#1a1c2c';
          ctx.lineWidth = 2;
          ctx.stroke();
          if (p.type.includes('crack')) {
            ctx.beginPath();
            ctx.moveTo(x + 22, y);
            ctx.lineTo(x + 28, y + 8);
            ctx.lineTo(x + 23, y + 15);
            ctx.moveTo(x + 50, y);
            ctx.lineTo(x + 45, y + 9);
            ctx.lineTo(x + 52, y + 15);
            ctx.stroke();
          }
          if (p.fake || p.glitched) {
            ctx.fillStyle = '#00ffff';
            ctx.fillRect(x + 8, y + 5, 12, 2);
            ctx.fillRect(x + 40, y + 9, 15, 2);
          }
          if (p.item) drawItem(x + p.itemX, y, p.item, p.glitched);
          ctx.restore();
        }
      }
    }

    function drawPlayerAt(x, y) {
      ctx.save();
      if (player.power) {
        ctx.fillStyle = player.power.endsWith('rocket') ? '#ef233c' : '#f97316';
        ctx.fillRect(x - 5, y + 8, 8, 22);
        ctx.fillRect(x + 33, y + 8, 8, 22);
      }
      ctx.fillStyle = '#ffcd75';
      ctx.strokeStyle = '#1a1c2c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(x, y, 36, 34, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38b764';
      ctx.fillRect(x + 2, y + 20, 32, 10);
      ctx.fillStyle = '#1a1c2c';
      const eye = player.facing === 1 ? 6 : -6;
      ctx.beginPath();
      ctx.arc(x + 14 + eye, y + 12, 2.5, 0, Math.PI * 2);
      ctx.arc(x + 23 + eye, y + 12, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x + 6, y + 34, 8, 6);
      ctx.fillRect(x + 22, y + 34, 8, 6);
      ctx.restore();
    }

    /* =========================================================
       RENDER AND LOOP
    ========================================================= */
    function draw() {
      if (!ctx) return;
      if (canvas.width && canvas.height) {
        // Always derive the transform from the actual drawable canvas area.
        // This avoids border offsets and stale scales after fullscreen changes.
        const rect = canvas.getBoundingClientRect();
        const scale = rect.height / HEIGHT;
        const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
        ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      }
      drawBackground();
      drawPlatforms();
      for (const p of particles) {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, screenY(p.altitude), 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      drawPlayerAt(player.x, screenY(player.altitude) - player.h);
    }

    function startGameLoop() {
      if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
      animationFrameId = requestAnimationFrame(gameLoop);
    }

    function gameLoop() {
      animationFrameId = null;
      if (!running) return;
      update();
      draw();
      if (frame % 180 === 0) saveProgress();
      if (running) animationFrameId = requestAnimationFrame(gameLoop);
    }

    /* =========================================================
       INITIALIZE
    ========================================================= */
    updateWorldUI();
    updateLevels();
    updateDisplayModeUI();
    updateModeBadge();
    resizeGameCanvas();
    draw();
    loadProgress();

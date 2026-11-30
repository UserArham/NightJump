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

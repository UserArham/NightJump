/* Player functions and game functions */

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

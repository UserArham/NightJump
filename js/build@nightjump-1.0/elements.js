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

(function () {
  "use strict";

  // --- DOM refs ---
  const startScreen = document.getElementById("start-screen");
  const gameOverScreen = document.getElementById("game-over");
  const hud = document.getElementById("hud");
  const scoreVal = document.getElementById("score-val");
  const heightVal = document.getElementById("height-val");
  const streakVal = document.getElementById("streak-val");
  const finalScore = document.getElementById("final-score");
  const finalHeight = document.getElementById("final-height");
  const finalBest = document.getElementById("final-best");
  const perfectText = document.getElementById("perfect-text");

  // --- Constants ---
  const BLOCK_HEIGHT = 0.2;
  const BASE_SIZE = 2;
  const PERFECT_THRESHOLD = 0.08;
  const MIN_WIDTH = 0.3;
  const CAMERA_OFFSET_Y = 4;
  const CAMERA_OFFSET_Z = 4;
  const SPEED_BASE = 2;
  const SPEED_PER_LEVEL = 0.15;
  const SPEED_CAP = 8;

  // --- Three.js setup ---
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1a2e);
  scene.fog = new THREE.Fog(0x1a1a2e, 12, 28);

  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(3, CAMERA_OFFSET_Y, CAMERA_OFFSET_Z);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.prepend(renderer.domElement);

  // --- Lights ---
  const ambient = new THREE.AmbientLight(0xffffff, 0.5);
  scene.add(ambient);
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(5, 10, 5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 0.5;
  dirLight.shadow.camera.far = 30;
  dirLight.shadow.camera.left = -6;
  dirLight.shadow.camera.right = 6;
  dirLight.shadow.camera.top = 6;
  dirLight.shadow.camera.bottom = -6;
  scene.add(dirLight);

  // --- State ---
  let state = "start"; // start | playing | over
  let stack = [];
  let fallingPieces = [];
  let score = 0;
  let streak = 0;
  let height = 0;
  let movingBlock = null;
  let direction = 1; // 1 or -1
  let axis = "x"; // alternates x, z
  let speed = SPEED_BASE;
  let cameraTargetY = CAMERA_OFFSET_Y;
  let shakeAmount = 0;
  let perfectFlashTimer = 0;
  let highScore = parseInt(localStorage.getItem("stackTowerHigh") || "0", 10);

  // --- Helpers ---
  function hueForLevel(level) {
    return (level * 28) % 360;
  }

  function blockMaterial(level, emissiveStrength) {
    const hue = hueForLevel(level);
    const color = new THREE.Color().setHSL(hue / 360, 0.65, 0.55);
    return new THREE.MeshStandardMaterial({
      color: color,
      emissive: emissiveStrength ? new THREE.Color(0xffd700) : new THREE.Color(0x000000),
      emissiveIntensity: emissiveStrength || 0,
      roughness: 0.5,
      metalness: 0.1,
    });
  }

  function createBlock(x, z, sizeX, sizeZ, level) {
    const geo = new THREE.BoxGeometry(sizeX, BLOCK_HEIGHT, sizeZ);
    const mat = blockMaterial(level, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, level * BLOCK_HEIGHT, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return { mesh, x, z, sizeX, sizeZ, level };
  }

  function spawnMovingBlock() {
    const prev = stack[stack.length - 1];
    const level = stack.length;
    const sizeX = prev.sizeX;
    const sizeZ = prev.sizeZ;
    axis = level % 2 === 1 ? "x" : "z";
    const startPos = axis === "x" ? -4 : -4;
    direction = 1;
    speed = Math.min(SPEED_BASE + height * SPEED_PER_LEVEL, SPEED_CAP);

    let x = axis === "x" ? startPos : prev.x;
    let z = axis === "z" ? startPos : prev.z;

    movingBlock = createBlock(x, z, sizeX, sizeZ, level);
  }

  function showPerfect() {
    perfectText.style.opacity = "1";
    perfectText.style.transition = "none";
    perfectFlashTimer = 0;
    setTimeout(function () {
      perfectText.style.transition = "opacity 0.6s";
      perfectText.style.opacity = "0";
    }, 50);
  }

  function flashGold(mesh) {
    mesh.material.emissive = new THREE.Color(0xffd700);
    mesh.material.emissiveIntensity = 0.6;
    setTimeout(function () {
      mesh.material.emissiveIntensity = 0.3;
    }, 100);
    setTimeout(function () {
      mesh.material.emissiveIntensity = 0;
      mesh.material.emissive = new THREE.Color(0x000000);
    }, 300);
  }

  function addFallingPiece(x, z, sizeX, sizeZ, level) {
    const geo = new THREE.BoxGeometry(sizeX, BLOCK_HEIGHT, sizeZ);
    const mat = blockMaterial(level, 0);
    mat.transparent = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, level * BLOCK_HEIGHT, z);
    mesh.castShadow = true;
    scene.add(mesh);
    fallingPieces.push({ mesh, vy: 0, life: 1 });
  }

  // --- Game logic ---
  function startGame() {
    // Clear scene of blocks
    for (let i = stack.length - 1; i >= 0; i--) {
      scene.remove(stack[i].mesh);
    }
    for (let i = 0; i < fallingPieces.length; i++) {
      scene.remove(fallingPieces[i].mesh);
    }
    if (movingBlock) scene.remove(movingBlock.mesh);

    stack = [];
    fallingPieces = [];
    movingBlock = null;
    score = 0;
    streak = 0;
    height = 0;
    shakeAmount = 0;

    scoreVal.textContent = "0";
    heightVal.textContent = "0";
    streakVal.textContent = "0";

    // Base block
    var base = createBlock(0, 0, BASE_SIZE, BASE_SIZE, 0);
    stack.push(base);

    spawnMovingBlock();

    state = "playing";
    startScreen.style.display = "none";
    gameOverScreen.style.display = "none";
    hud.style.display = "block";
    cameraTargetY = CAMERA_OFFSET_Y;
  }

  function dropBlock() {
    if (state !== "playing" || !movingBlock) return;

    var prev = stack[stack.length - 1];
    var curr = movingBlock;
    movingBlock = null;

    // Compute overlap
    var delta, overlapX, overlapZ, newX, newZ, newSizeX, newSizeZ;

    if (axis === "x") {
      delta = curr.mesh.position.x - prev.x;
      overlapX = prev.sizeX - Math.abs(delta);
      overlapZ = curr.sizeZ;
      if (overlapX < MIN_WIDTH) { gameOver(); scene.remove(curr.mesh); return; }

      // Perfect check
      if (Math.abs(delta) < PERFECT_THRESHOLD) {
        // Perfect placement
        newX = prev.x;
        newSizeX = Math.min(prev.sizeX, curr.sizeX + 0.03 * streak);
        newSizeZ = Math.min(prev.sizeZ, curr.sizeZ + 0.03 * streak);
        streak++;
        score += 3;
        showPerfect();
      } else {
        streak = 0;
        score += 1;
        newX = prev.x + delta / 2;
        newSizeX = overlapX;
        newSizeZ = curr.sizeZ;

        // Falling piece (overhang)
        var chopSizeX = Math.abs(delta);
        var chopX = delta > 0
          ? newX + overlapX / 2 + chopSizeX / 2
          : newX - overlapX / 2 - chopSizeX / 2;
        addFallingPiece(chopX, curr.mesh.position.z, chopSizeX, curr.sizeZ, curr.level);
      }
      newZ = prev.z;
    } else {
      delta = curr.mesh.position.z - prev.z;
      overlapZ = prev.sizeZ - Math.abs(delta);
      overlapX = curr.sizeX;
      if (overlapZ < MIN_WIDTH) { gameOver(); scene.remove(curr.mesh); return; }

      if (Math.abs(delta) < PERFECT_THRESHOLD) {
        newZ = prev.z;
        newSizeZ = Math.min(prev.sizeZ, curr.sizeZ + 0.03 * streak);
        newSizeX = Math.min(prev.sizeX, curr.sizeX + 0.03 * streak);
        streak++;
        score += 3;
        showPerfect();
      } else {
        streak = 0;
        score += 1;
        newZ = prev.z + delta / 2;
        newSizeZ = overlapZ;
        newSizeX = curr.sizeX;

        var chopSizeZ = Math.abs(delta);
        var chopZ = delta > 0
          ? newZ + overlapZ / 2 + chopSizeZ / 2
          : newZ - overlapZ / 2 - chopSizeZ / 2;
        addFallingPiece(curr.mesh.position.x, chopZ, curr.sizeX, chopSizeZ, curr.level);
      }
      newX = prev.x;
    }

    // Remove old moving block mesh, create proper sized one
    scene.remove(curr.mesh);
    var placed = createBlock(newX, newZ, newSizeX, newSizeZ, curr.level);
    stack.push(placed);

    if (streak > 0) flashGold(placed.mesh);

    height = stack.length - 1;
    scoreVal.textContent = score;
    heightVal.textContent = height;
    streakVal.textContent = streak;

    // Screen shake
    shakeAmount = 0.08;

    // Camera target
    cameraTargetY = height * BLOCK_HEIGHT + CAMERA_OFFSET_Y;

    // Spawn next
    spawnMovingBlock();
  }

  function gameOver() {
    state = "over";
    hud.style.display = "none";

    if (score > highScore) {
      highScore = score;
      localStorage.setItem("stackTowerHigh", String(highScore));
    }

    finalScore.textContent = score;
    finalHeight.textContent = "Height: " + height;
    finalBest.textContent = "Best: " + highScore;
    gameOverScreen.style.display = "flex";
  }

  // --- Input ---
  function onTap() {
    if (state === "playing") dropBlock();
  }

  document.addEventListener("keydown", function (e) {
    if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      onTap();
    }
  });
  renderer.domElement.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    onTap();
  });
  document.getElementById("play-btn").addEventListener("click", function (e) {
    e.stopPropagation();
    startGame();
  });
  document.getElementById("retry-btn").addEventListener("click", function (e) {
    e.stopPropagation();
    startGame();
  });

  // --- Resize ---
  window.addEventListener("resize", function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // --- Animation loop ---
  var clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    var dt = clock.getDelta();
    if (dt > 0.1) dt = 0.1; // clamp

    // Move block
    if (state === "playing" && movingBlock) {
      var pos = movingBlock.mesh.position;
      if (axis === "x") {
        pos.x += speed * direction * dt;
        if (pos.x > 4) { pos.x = 4; direction = -1; }
        if (pos.x < -4) { pos.x = -4; direction = 1; }
        movingBlock.x = pos.x;
      } else {
        pos.z += speed * direction * dt;
        if (pos.z > 4) { pos.z = 4; direction = -1; }
        if (pos.z < -4) { pos.z = -4; direction = 1; }
        movingBlock.z = pos.z;
      }
    }

    // Falling pieces
    for (var i = fallingPieces.length - 1; i >= 0; i--) {
      var fp = fallingPieces[i];
      fp.vy -= 9.8 * dt;
      fp.mesh.position.y += fp.vy * dt;
      fp.mesh.rotation.x += dt * 2;
      fp.mesh.rotation.z += dt * 1.5;
      fp.life -= dt * 0.8;
      fp.mesh.material.opacity = Math.max(0, fp.life);
      if (fp.life <= 0) {
        scene.remove(fp.mesh);
        fp.mesh.geometry.dispose();
        fp.mesh.material.dispose();
        fallingPieces.splice(i, 1);
      }
    }

    // Camera smooth follow
    var targetY = cameraTargetY;
    camera.position.y += (targetY - camera.position.y) * 2 * dt;

    // Screen shake
    var shakeX = 0, shakeY = 0;
    if (shakeAmount > 0.001) {
      shakeX = (Math.random() - 0.5) * shakeAmount;
      shakeY = (Math.random() - 0.5) * shakeAmount;
      shakeAmount *= 0.85;
    } else {
      shakeAmount = 0;
    }

    camera.position.x = 3 + shakeX;
    var lookY = camera.position.y - CAMERA_OFFSET_Y + shakeY;
    camera.lookAt(0, lookY, 0);

    // Update directional light to follow
    dirLight.position.set(5, camera.position.y + 6, 5);
    dirLight.target.position.set(0, camera.position.y - CAMERA_OFFSET_Y, 0);
    dirLight.target.updateMatrixWorld();

    renderer.render(scene, camera);
  }

  animate();
})();

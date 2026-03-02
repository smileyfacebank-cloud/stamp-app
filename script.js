const canvas = document.getElementById('main-canvas');
const ctx = canvas.getContext('2d');
const bgInput = document.getElementById('bg-input');
const stampInput = document.getElementById('stamp-input');
const downloadBtn = document.getElementById('download-btn');
const hintText = document.getElementById('hint-text');
const statusOverlay = document.getElementById('status-overlay');
const statusText = document.getElementById('status-text');
const progressFill = document.getElementById('progress-fill');
const photoIndicator = document.getElementById('photo-indicator');
const arrowLeft = document.getElementById('nav-arrow-left');
const arrowRight = document.getElementById('nav-arrow-right');

const resultOverlay = document.getElementById('result-overlay');
const resultGrid = document.getElementById('result-grid');
const closeResultBtn = document.getElementById('close-result-btn');

let bgFiles = [];
let currentIdx = -1;
let bgImageDisplay = null;

let photoStates = [];
let stamps = [];
let activeStampIndex = -1;

const DB_NAME = 'StampAppDB';
const STORE_NAME = 'stamps';
let db;

const offscreenCanvas = document.createElement('canvas');
const offCtx = offscreenCanvas.getContext('2d');

function initDB() {
    return new Promise((resolve) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = (e) => { e.target.result.createObjectStore(STORE_NAME); };
        request.onsuccess = (e) => { db = e.target.result; resolve(); };
    });
}

async function saveLastStamp(imgDataUrl) {
    if (!db) return;
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(imgDataUrl, 'lastUsedStamp');
}

async function loadLastStamp() {
    if (!db) return null;
    return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get('lastUsedStamp');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
    });
}

async function init() {
    await initDB();
    const lastStampData = await loadLastStamp();
    if (lastStampData) {
        const img = new Image();
        img.onload = () => {
            const initStamp = {
                img: img, x: 300, y: 300, scale: 0.5, rotation: 0, dataUrl: lastStampData
            };
            stamps = [initStamp]; activeStampIndex = 0; draw();
            hintText.innerText = '✨ Previous stamp loaded ✨';
        };
        img.src = lastStampData;
    }
}

function initCanvas() {
    canvas.style.width = '95%'; canvas.style.height = 'auto';
}
window.addEventListener('resize', initCanvas);
initCanvas();
init();

function getBackgroundBrightness(x, y) {
    if (!bgImageDisplay) return 255;
    const size = 10;
    offscreenCanvas.width = size; offscreenCanvas.height = size;
    offCtx.drawImage(bgImageDisplay, x - size / 2, y - size / 2, size, size, 0, 0, size, size);
    if (x < 0 || y < 0 || x > bgImageDisplay.width || y > bgImageDisplay.height) return 255;
    try {
        const data = offCtx.getImageData(0, 0, size, size).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
        const count = data.length / 4;
        return ((r / count) * 299 + (g / count) * 587 + (b / count) * 114) / 1000;
    } catch (e) { return 255; }
}

function clampStamp(stamp) {
    if (!bgImageDisplay) return;
    const hw = (stamp.img.width * stamp.scale) / 2;
    const hh = (stamp.img.height * stamp.scale) / 2;
    stamp.x = Math.max(hw, Math.min(canvas.width - hw, stamp.x));
    stamp.y = Math.max(hh, Math.min(canvas.height - hh, stamp.y));
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bgImageDisplay) ctx.drawImage(bgImageDisplay, 0, 0, canvas.width, canvas.height);
    stamps.forEach((stamp, index) => {
        const brightness = getBackgroundBrightness(stamp.x, stamp.y);
        const filter = brightness < 128 ? 'invert(100%)' : 'none';
        ctx.save();
        ctx.translate(stamp.x, stamp.y); ctx.rotate(stamp.rotation); ctx.scale(stamp.scale, stamp.scale);
        ctx.filter = filter;
        ctx.drawImage(stamp.img, -stamp.img.width / 2, -stamp.img.height / 2);
        ctx.restore(); ctx.filter = 'none';
    });
}

async function goToPhoto(index) {
    if (index < 0 || index >= bgFiles.length) return;
    if (currentIdx !== -1) {
        photoStates[currentIdx] = { stamps: JSON.parse(JSON.stringify(stamps)) };
        photoStates[currentIdx].stamps.forEach((s, i) => { s.img = stamps[i].img; });
    }
    currentIdx = index;
    const file = bgFiles[currentIdx];
    await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => { canvas.width = img.width; canvas.height = img.height; bgImageDisplay = img; resolve(); };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
    if (photoStates[currentIdx] && photoStates[currentIdx].stamps.length > 0) {
        stamps = photoStates[currentIdx].stamps;
        stamps.forEach(clampStamp);
    } else {
        if (stamps.length > 0) {
            stamps.forEach(s => {
                if (s.x > canvas.width || s.y > canvas.height) { s.x = canvas.width / 2; s.y = canvas.height / 2; }
                clampStamp(s);
            });
        }
    }
    photoIndicator.innerText = `${currentIdx + 1} / ${bgFiles.length}`; photoIndicator.classList.remove('hidden');
    if (bgFiles.length > 1) {
        if (currentIdx > 0) arrowLeft.classList.remove('hidden'); else arrowLeft.classList.add('hidden');
        if (currentIdx < bgFiles.length - 1) arrowRight.classList.remove('hidden'); else arrowRight.classList.add('hidden');
    } else {
        arrowLeft.classList.add('hidden'); arrowRight.classList.add('hidden');
    }
    hintText.innerText = 'Slide or Double-tap edges to change';
    draw();
}

bgInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    bgFiles = files; photoStates = new Array(files.length).fill(null).map(() => ({ stamps: [] }));
    await goToPhoto(0);
});

stampInput.addEventListener('change', (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
            const dataUrl = event.target.result;
            // 既存のスタンプがあれば位置とスケールを引き継ぐ
            let newX = canvas.width / 2;
            let newY = canvas.height / 2;
            let newScale = 0.5;
            let newRotation = 0;

            if (stamps.length > 0) {
                const old = stamps[0];
                newX = old.x; newY = old.y; newScale = old.scale; newRotation = old.rotation;
            }

            const newStamp = { img: img, x: newX, y: newY, scale: newScale, rotation: newRotation };
            clampStamp(newStamp);
            stamps = [newStamp]; // 常に1つだけにする（追加ではなく置換）
            activeStampIndex = 0;
            draw();
            saveLastStamp(dataUrl);
            hintText.innerText = '✨ Stamp changed ✨';
        };
        img.src = event.target.result;
    };
    reader.readAsDataURL(file);
});

let isDragging = false;
let startX, startY; let slideStartX = 0;
let lastDist = 0;
let lastTapTime = 0;
let ignoreSlide = false;
let isEdgeSlide = false;
let initialScale = 1;

canvas.addEventListener('touchstart', (e) => {
    e.preventDefault(); const touch = e.touches[0];
    const rect = canvas.getBoundingClientRect(); const scaleX = canvas.width / rect.width; const scaleY = canvas.height / rect.height;
    const tx = (touch.clientX - rect.left) * scaleX; const ty = (touch.clientY - rect.top) * scaleY;

    slideStartX = touch.clientX;
    const edgeMargin = rect.width * 0.15;
    isEdgeSlide = (touch.clientX < rect.left + edgeMargin || touch.clientX > rect.right - edgeMargin);

    if (e.touches.length >= 2) {
        isDragging = false;
        ignoreSlide = true;
        const t1 = e.touches[0]; const t2 = e.touches[1];
        lastDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        if (activeStampIndex !== -1) initialScale = stamps[activeStampIndex].scale;
    }

    const now = Date.now();
    const isDoubleTap = now - lastTapTime < 300;
    lastTapTime = now;

    if (isDoubleTap) {
        if (isEdgeSlide && bgFiles.length > 1) {
            if (tx < (canvas.width / 2)) goToPhoto(currentIdx - 1);
            else goToPhoto(currentIdx + 1);
            return;
        }
        return;
    }

    if (isEdgeSlide && e.touches.length === 1) {
        isDragging = false;
    } else {
        ignoreSlide = true;

        let hitIndex = -1;
        for (let i = stamps.length - 1; i >= 0; i--) {
            const s = stamps[i]; const dx = tx - s.x; const dy = ty - s.y;
            if (Math.abs(dx) < (s.img.width * s.scale / 2) && Math.abs(dy) < (s.img.height * s.scale / 2)) {
                hitIndex = i; break;
            }
        }

        if (e.touches.length === 1) {
            if (hitIndex !== -1) {
                activeStampIndex = hitIndex; isDragging = true;
                startX = tx - stamps[activeStampIndex].x; startY = ty - stamps[activeStampIndex].y;
            } else if (stamps.length > 0) {
                activeStampIndex = stamps.length - 1; isDragging = true;
                startX = tx - stamps[activeStampIndex].x; startY = ty - stamps[activeStampIndex].y;
            } else { activeStampIndex = -1; }
        }
    }
    draw();
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (activeStampIndex === -1) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width; const scaleY = canvas.height / rect.height;

    if (e.touches.length === 1 && isDragging) {
        const touch = e.touches[0];
        stamps[activeStampIndex].x = (touch.clientX - rect.left) * scaleX - startX;
        stamps[activeStampIndex].y = (touch.clientY - rect.top) * scaleY - startY;
        clampStamp(stamps[activeStampIndex]);
    } else if (e.touches.length === 2) {
        ignoreSlide = true;
        const t1 = e.touches[0]; const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const delta = dist - lastDist;
        stamps[activeStampIndex].scale = initialScale * Math.pow(1.004, delta);
        if (stamps[activeStampIndex].scale < 0.05) stamps[activeStampIndex].scale = 0.05;
        clampStamp(stamps[activeStampIndex]);
    }
    draw();
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) {
        if (isEdgeSlide && !ignoreSlide && bgFiles.length > 1) {
            const touchEndX = e.changedTouches[0].clientX;
            const diffX = touchEndX - slideStartX;
            if (Math.abs(diffX) > 50) {
                if (diffX > 0) goToPhoto(currentIdx - 1);
                else goToPhoto(currentIdx + 1);
            }
        }
        isDragging = false; ignoreSlide = false; isEdgeSlide = false; lastDist = 0;
    } else if (e.touches.length === 1) {
        isDragging = false;
        ignoreSlide = true;
    }
});

downloadBtn.addEventListener('click', async () => {
    if (bgFiles.length === 0) return alert('Choose photos first!');

    // 現在の状態を保存
    photoStates[currentIdx] = { stamps: JSON.parse(JSON.stringify(stamps)) };
    photoStates[currentIdx].stamps.forEach((s, i) => { s.img = stamps[i].img; });

    // 未加工の写真にスタンプをコピー
    for (let i = 0; i < bgFiles.length; i++) {
        if (!photoStates[i] || photoStates[i].stamps.length === 0) {
            photoStates[i] = { stamps: JSON.parse(JSON.stringify(stamps)) };
            photoStates[i].stamps.forEach((s, j) => { s.img = stamps[j].img; });
        }
    }

    statusOverlay.classList.remove('hidden');
    const total = bgFiles.length; activeStampIndex = -1;
    const zip = new JSZip();

    for (let i = 0; i < total; i++) {
        statusText.innerText = `Saving... (${i + 1} / ${total})`;

        await new Promise(resolve => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    canvas.width = img.width; canvas.height = img.height;
                    bgImageDisplay = img; stamps = photoStates[i].stamps;
                    draw(); resolve();
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(bgFiles[i]);
        });

        // Blob生成してZIPに追加
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        zip.file(`stamped-${i + 1}.png`, blob);
    }

    statusText.innerText = 'Creating ZIP...';
    try {
        const content = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(content);
        link.download = `stamped_photos_${new Date().getTime()}.zip`;
        link.click();
    } catch (e) {
        console.error('ZIP failed:', e);
        alert('Saved failed.');
    }

    statusOverlay.classList.add('hidden');
    draw(); // 元の表示に戻す
    await goToPhoto(currentIdx);
});

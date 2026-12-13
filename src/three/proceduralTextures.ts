import * as THREE from 'three';

export function createRoomWallTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Cool architectural gray-white wall tiles matching reference room
  ctx.fillStyle = '#bfc4c9';
  ctx.fillRect(0, 0, size, size);

  const cells = 4;
  const cellSize = size / cells;
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const shade = 186 + ((row * 7 + col * 11) % 14);
      ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 6})`;
      ctx.fillRect(col * cellSize + 3, row * cellSize + 3, cellSize - 6, cellSize - 6);

      // Subtle bevel highlight inside each square tile
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(col * cellSize + 5, row * cellSize + 5, cellSize - 10, cellSize - 10);
    }
  }

  // Crisp dark grout lines
  ctx.strokeStyle = '#626870';
  ctx.lineWidth = 4;
  for (let i = 0; i <= cells; i += 1) {
    const p = i * cellSize;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

export function createRoomFloorTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cfd3d7';
  ctx.fillRect(0, 0, size, size);

  const cells = 4;
  const cellSize = size / cells;
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const shade = 204 + ((row * 5 + col * 9) % 10);
      ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 4})`;
      ctx.fillRect(col * cellSize + 2, row * cellSize + 2, cellSize - 4, cellSize - 4);
    }
  }

  // Subtle floor mottling
  for (let i = 0; i < 260; i += 1) {
    const x = (i * 157) % size;
    const y = (i * 263) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(90,98,108,0.07)';
    ctx.beginPath();
    ctx.arc(x, y, 8 + (i % 14), 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine floor slab seams
  ctx.strokeStyle = 'rgba(120, 128, 136, 0.38)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cells; i += 1) {
    const p = i * cellSize;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(9, 8);
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

export function createSeniorBoardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);

  const renderBoard = (portraitImg?: HTMLImageElement) => {
    // Deep matte classroom chalkboard slate green-charcoal
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#14332b');
    bg.addColorStop(0.5, '#173c32');
    bg.addColorStop(1, '#102922');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle chalk smudge clouds
    for (let i = 0; i < 32; i += 1) {
      const cx = (i * 389) % w;
      const cy = (i * 227) % h;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 150 + (i % 90), 56 + (i % 45), 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp inner chalk border
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
    ctx.lineWidth = 6;
    ctx.strokeRect(42, 42, w - 84, h - 84);

    // Left panel: Portrait photo frame
    const frameX = 96;
    const frameY = 108;
    const frameW = 636;
    const frameH = 808;

    ctx.save();
    ctx.fillStyle = '#0e241e';
    ctx.beginPath();
    ctx.roundRect(frameX, frameY, frameW, frameH, 24);
    ctx.fill();

    if (portraitImg && portraitImg.naturalWidth > 0 && portraitImg.naturalHeight > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(frameX + 10, frameY + 10, frameW - 20, frameH - 20, 18);
      ctx.clip();

      const targetW = frameW - 20;
      const targetH = frameH - 20;
      const imgAspect = portraitImg.naturalWidth / portraitImg.naturalHeight;
      const boxAspect = targetW / targetH;
      let sx = 0;
      let sy = 0;
      let sw = portraitImg.naturalWidth;
      let sh = portraitImg.naturalHeight;
      if (imgAspect > boxAspect) {
        sw = portraitImg.naturalHeight * boxAspect;
        sx = (portraitImg.naturalWidth - sw) * 0.5;
      } else {
        sh = portraitImg.naturalWidth / boxAspect;
        sy = (portraitImg.naturalHeight - sh) * 0.28;
      }
      ctx.drawImage(portraitImg, sx, sy, sw, sh, frameX + 10, frameY + 10, targetW, targetH);
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(frameX, frameY, frameW, frameH, 24);
    ctx.stroke();
    ctx.restore();

    // Right side: GIANT "SENIOR" + small "6143" only
    const textCenterX = 1368;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 286px "Space Grotesk", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('SENIOR', textCenterX, h * 0.46, 1140);

    // Small password line "Password: 6143"
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#fde68a';
    ctx.font = '600 54px "Space Grotesk", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Password: 6143', textCenterX, h * 0.67);
    ctx.restore();
  };

  renderBoard();
  tex.needsUpdate = true;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    renderBoard(img);
    tex.needsUpdate = true;
  };
  img.src = '/assets/aistudio/icon_589ec1f2.png';
  if (img.complete && img.naturalWidth > 0) {
    renderBoard(img);
    tex.needsUpdate = true;
  }

  return tex;
}

export function createControlPanelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // 3 monitor boxes like reference wall panel
  for (let i = 0; i < 3; i += 1) {
    const bx = 32 + i * 156;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx, 34, 132, 118);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.strokeRect(bx, 34, 132, 118);

    // Mini screen bars
    ctx.fillStyle = i === 1 ? '#facc15' : '#38bdf8';
    ctx.fillRect(bx + 16, 56, 100, 12);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(bx + 16, 82, 72, 10);
    ctx.fillRect(bx + 16, 102, 86, 10);

    // Yellow indicator lights above/below
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(bx + 66, 186, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createBatWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, '#5a3118');
  grad.addColorStop(0.45, '#8c4c22');
  grad.addColorStop(0.85, '#6a3819');
  grad.addColorStop(1, '#472310');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Charred wood grain streaks (Hell Slugger look)
  for (let i = 0; i < 65; i += 1) {
    const x = (i * 17) % size;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(28, 12, 5, 0.45)' : 'rgba(180, 108, 48, 0.25)';
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 6, size * 0.33, x - 6, size * 0.66, x + 2, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    4,
    size / 2,
    size / 2,
    size / 2,
  );
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.46)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.18)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function drawNameplateCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  accentColor: string,
  speaking: boolean,
  isOnStage: boolean,
) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const label = isOnStage ? `${name} · Stage` : name;
  ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
  const metrics = ctx.measureText(label);
  const pillW = Math.min(w - 16, Math.max(120, metrics.width + 44));
  const pillX = (w - pillW) / 2;
  const pillY = 14;
  const pillH = 44;

  ctx.fillStyle = speaking ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.78)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 12);
  ctx.fill();

  ctx.strokeStyle = speaking ? accentColor : 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = speaking ? 2.5 : 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, pillY + pillH / 2 + 1, pillW - 24);
}

export function drawChatBubbleCanvas(canvas: HTMLCanvasElement, text: string, accentColor: string) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const clean = text.slice(0, 56) + (text.length > 56 ? '…' : '');
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
  const metrics = ctx.measureText(clean);
  const boxW = Math.min(w - 24, Math.max(160, metrics.width + 52));
  const boxX = (w - boxW) / 2;
  const boxY = 12;
  const boxH = 60;

  ctx.save();
  // Soft outer drop shadow so the bubble pops off any background
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;

  // High-contrast dark slate bubble instead of white-on-white
  ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 16);
  ctx.fill();
  ctx.restore();

  // Bright accent border
  ctx.strokeStyle = accentColor || '#38bdf8';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 16);
  ctx.stroke();

  // Pointer tail
  ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 10, boxY + boxH - 1);
  ctx.lineTo(w / 2 + 10, boxY + boxH - 1);
  ctx.lineTo(w / 2, boxY + boxH + 12);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = accentColor || '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 10, boxY + boxH);
  ctx.lineTo(w / 2, boxY + boxH + 12);
  ctx.lineTo(w / 2 + 10, boxY + boxH);
  ctx.stroke();

  // Crisp bright highlight text
  ctx.fillStyle = '#fef08a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, w / 2, boxY + boxH / 2 + 1, boxW - 32);
}

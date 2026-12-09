// The faces of the cards that fly onto the pitch (CardPlay.tsx), drawn to canvases: one per cost (its colour, its cost
// and what it plays as), and one back, gold-edged, so a flying card stands out against the stands.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { roleOf } from "@retainlearn/core";
import { COLORS } from "#features/campus/scene/util.ts";
import { COST_COLOR } from "#features/stadium/stadiumView.ts";

export function useCardFaces(): { faces: THREE.CanvasTexture[]; back: THREE.CanvasTexture } {
  const made = useMemo(
    () =>
      [1, 2, 3, 4, 0].map(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 360 });
        const t = new THREE.CanvasTexture(canvas);
        t.colorSpace = THREE.SRGBColorSpace;
        return { canvas, t };
      }),
    [],
  );
  useEffect(() => {
    let live = true;
    const font = (size: number, weight = 800) => `${weight} ${size}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
    const draw = () => {
      if (!live) return;
      made.forEach(({ canvas, t }, i) => {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const cost = i + 1;
        const colour = COST_COLOR[cost] ?? COLORS.amber;
        ctx.clearRect(0, 0, 256, 360);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (i === 4) {
          ctx.fillStyle = COLORS.amber;
          ctx.beginPath();
          ctx.roundRect(0, 0, 256, 360, 26);
          ctx.fill();
          ctx.fillStyle = COLORS.indigoDeep;
          ctx.beginPath();
          ctx.roundRect(12, 12, 232, 336, 18);
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.35)";
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.roundRect(28, 28, 200, 304, 14);
          ctx.stroke();
          ctx.fillStyle = COLORS.amber;
          ctx.beginPath();
          ctx.arc(128, 180, 62, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.font = font(92);
          ctx.fillText("?", 128, 186);
        } else {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.roundRect(0, 0, 256, 360, 26);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.roundRect(12, 12, 232, 336, 18);
          ctx.fill();
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.arc(54, 54, 30, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.font = font(36);
          ctx.fillText(String(cost), 54, 56);
          ctx.fillStyle = COLORS.ink;
          ctx.font = font(150);
          ctx.fillText("?", 128, 190);
          ctx.font = font(30, 700);
          ctx.fillStyle = colour;
          ctx.fillText(roleOf(cost).toUpperCase(), 128, 312, 216);
        }
        t.needsUpdate = true;
      });
    };
    draw();
    document.fonts?.load(font(36)).then(draw, () => {});
    return () => void (live = false);
  }, [made]);
  useEffect(() => () => made.forEach(({ t }) => t.dispose()), [made]);
  return { faces: made.slice(0, 4).map((f) => f.t), back: made[4]!.t };
}

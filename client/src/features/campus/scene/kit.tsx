// The campus's look (the prototype's scene/kit.jsx, "kit" look): Kenney's CC0 kits (kenney.nl), Modular Buildings for
// walls, Nature Kit for trees and Mini Characters for people, in public/models (README there). No Draco or Meshopt:
// their decoders need WebAssembly, which the site's CSP doesn't allow. The people use KHR_mesh_quantization instead,
// which three reads natively, and textures stay separate files because the CSP also blocks blob: images.
// The stadium's crowds are baked here from the same characters (useFans), and its team kits are the clothes cut here
// (the coach wears one).
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { onSkyLight } from "./daylight.ts";
import { CELL } from "./layout.ts";

const PIECES = "/models/buildings/pieces.gltf";
const NATURE = "/models/nature/nature.gltf";
const VARIANTS = ["a", "b", "c", "d", "e", "f"].flatMap((v) => [`female-${v}`, `male-${v}`]);
const PEOPLE = VARIANTS.map((v) => `/models/people/character-${v}.gltf`);
const ANIMS = "/models/people/character-male-a.gltf"; // the one file that keeps the animations; every character shares its bones
export const PEOPLE_COUNT = PEOPLE.length;
const useModel = (url: string) => useGLTF(url, false, false);

export function preloadKit(): void {
  useGLTF.preload(PIECES, false, false);
  useGLTF.preload(NATURE, false, false);
  for (const url of PEOPLE) useGLTF.preload(url, false, false);
}

const UP = new THREE.Vector3(0, 1, 0);
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;
const isSkinned = (o: THREE.Object3D): o is THREE.SkinnedMesh => (o as THREE.SkinnedMesh).isSkinnedMesh === true;

// ---------- trees ----------

const TREE_KINDS = ["tree_default", "tree_oak", "tree_fat"];
const TREE_SCALE = 2.8; // the kit's trees are about 1.7 m tall and slim
const LEAVES = ["#7CC99D", "#95D6AE", "#6BBE90"]; // the campus greens
type TreePartData = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; leafy: boolean };

// The trees, three kinds in turn. Each kind's bark and leaves are one instanced mesh apiece, so all the campus's trees
// cost six draw calls. Leaves keep the campus greens, varied per tree. spots: [x, z, scale?].
export function KitTrees({ spots }: { spots: readonly (readonly [number, number, number?])[] }) {
  const gltf = useModel(NATURE);
  const kinds = useMemo(() => {
    gltf.scene.updateMatrixWorld(true);
    return TREE_KINDS.map((name) => {
      const root = gltf.scene.getObjectByName(name);
      if (!root) return [];
      const toRoot = root.matrixWorld.clone().invert();
      const parts: TreePartData[] = [];
      root.traverse((o) => {
        if (!isMesh(o)) return;
        const geometry = o.geometry.clone().applyMatrix4(toRoot.clone().multiply(o.matrixWorld));
        const source = o.material as THREE.MeshStandardMaterial;
        const leafy = /leaf/i.test(source.name);
        const material = source.clone();
        // glTF materials are fully metallic unless they say otherwise, which renders dark with no environment.
        material.metalness = 0;
        material.roughness = 0.9;
        if (leafy) material.color.set("#FFFFFF");
        parts.push({ geometry, material, leafy });
      });
      return parts;
    });
  }, [gltf]);
  return (
    <>
      {kinds.flatMap((parts, k) => {
        const mine = spots.filter((_, i) => i % TREE_KINDS.length === k);
        return parts.map((part, j) => <TreePart key={`${k}-${j}-${mine.length}`} part={part} spots={mine} />);
      })}
    </>
  );
}

function TreePart({ part, spots }: { part: TreePartData; spots: readonly (readonly [number, number, number?])[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    spots.forEach(([x, z, s = 1], i) => {
      q.setFromAxisAngle(UP, (x * 12.9898 + z * 78.233) % (Math.PI * 2));
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3().setScalar(s * TREE_SCALE)));
      if (part.leafy) mesh.setColorAt(i, c.set(LEAVES[i % LEAVES.length] ?? "#7CC99D"));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [spots, part]);
  return <instancedMesh ref={ref} args={[part.geometry, part.material, spots.length]} castShadow />;
}

// ---------- buildings ----------

// Kenney's buildings take every colour from one palette texture: 16 swatch columns, in two rows. The campus look is a
// recoloured copy: white walls, indigo roofs, amber awnings. Lit windows are the same palette with the glass swatch
// warm yellow and glowing, so a building's windows light up cell by cell at no extra cost.
type Swatch = readonly ["top" | "bottom", number];
const SWATCH = { glass: ["top", 11], awning: ["top", 1], walls: ["bottom", 15], trim: ["bottom", 14], roof: ["bottom", 13], wood: ["bottom", 10], woodDark: ["bottom", 11] } as const satisfies Record<string, Swatch>;
type Colours = Record<keyof typeof SWATCH, string>;
const BASE_COLOURS: Colours = { walls: "#F6F6FC", trim: "#FFFFFF", glass: "#C9CDEB", awning: "#F59E0B", roof: "#4F46E5", wood: "#3B33C4", woodDark: "#2E2A6B" };
const COLD_COLOURS: Colours = { walls: "#E4E5EF", trim: "#EEEFF5", glass: "#C5C8DC", awning: "#B8B9CC", roof: "#8E92B6", wood: "#6E7196", woodDark: "#5B5F8F" };
// glow: the lit windows' colour, and how brightly they glow by day and after dark (the sky turns the lights on).
type Palette = { colours: Colours; glow?: readonly [string, number, number] };
const PALETTES = {
  base: { colours: BASE_COLOURS },
  lit: { colours: { ...BASE_COLOURS, glass: "#FFD36A" }, glow: ["#FFB12E", 0.45, 1.15] },
  cooling: { colours: { ...BASE_COLOURS, glass: "#F1D9A0" }, glow: ["#E8B860", 0.15, 0.5] },
  cold: { colours: COLD_COLOURS },
  coldLit: { colours: { ...COLD_COLOURS, glass: "#E4DBC0" } },
} as const satisfies Record<string, Palette>;
type PaletteName = keyof typeof PALETTES;
const SIZE = 128; // the palette drawn small: flat colours need few pixels

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const swatchRect = ([row, col]: Swatch): [number, number, number, number] => [col * (SIZE / 16), row === "top" ? SIZE / 2 : (SIZE * 3) / 4, SIZE / 16, SIZE / 4];

function texture(canvas: HTMLCanvasElement, like: THREE.Texture): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.wrapS = like.wrapS;
  t.wrapT = like.wrapT;
  t.magFilter = like.magFilter;
  t.minFilter = like.minFilter;
  t.rotation = like.rotation;
  t.offset.copy(like.offset);
  t.repeat.copy(like.repeat);
  t.center.copy(like.center);
  return t;
}

// The palette with some swatches recoloured, keeping each swatch's shading (its brightness relative to its average).
function recolour(image: CanvasImageSource, like: THREE.Texture, colours: Colours): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return texture(canvas, like);
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  const d = img.data;
  const lum = (i: number) => (d[i] ?? 0) * 0.3 + (d[i + 1] ?? 0) * 0.59 + (d[i + 2] ?? 0) * 0.11;
  for (const [key, hex] of Object.entries(colours) as [keyof Colours, string][]) {
    const [x0, y0, w, h] = swatchRect(SWATCH[key]);
    let sum = 0;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) sum += lum((y * SIZE + x) * 4);
    const avg = sum / (w * h) || 1;
    const [r, g, b] = rgb(hex);
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * SIZE + x) * 4;
        const k = lum(i) / avg;
        d[i] = Math.min(255, r * k);
        d[i + 1] = Math.min(255, g * k);
        d[i + 2] = Math.min(255, b * k);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return texture(canvas, like);
}

// Two kinds of glow. Every material lights itself a little with its own colours (SELF_LIT, the emissive map), so
// walls in their own shade still read white by day; after dark that fades. Lit windows glow on top of that, from a
// mask of just the glass in the glow colour, added in the shader, so they brighten at night while the walls darken.
const SELF_LIT = 0.22;
function glassMask(like: THREE.Texture, hex: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = hex;
    ctx.fillRect(...swatchRect(SWATCH.glass));
  }
  return texture(canvas, like);
}
type Windows = { glow: { value: number }; day: number; night: number };
function withWindows(material: THREE.MeshStandardMaterial, mask: THREE.Texture, [, day, night]: readonly [string, number, number]): THREE.MeshStandardMaterial {
  const glow = { value: day };
  material.userData.windows = { glow, day, night } satisfies Windows;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windowMap = { value: mask };
    shader.uniforms.windowGlow = glow;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D windowMap;\nuniform float windowGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += texture2D( windowMap, vEmissiveMapUv ).rgb * windowGlow;");
  };
  material.customProgramCacheKey = () => "kit-windows";
  return material;
}

type Kit = { geo: Record<string, THREE.BufferGeometry>; mats: Record<PaletteName, THREE.MeshStandardMaterial> };
const kits = new WeakMap<object, Kit>();
export function useKitPieces(): Kit {
  const gltf = useModel(PIECES);
  const kit = useMemo(() => {
    const known = kits.get(gltf);
    if (known) return known;
    const geo: Record<string, THREE.BufferGeometry> = {};
    let original: THREE.Texture | null = null;
    gltf.scene.traverse((o) => {
      if (!isMesh(o)) return;
      geo[o.name] = o.geometry;
      original ??= (o.material as THREE.MeshStandardMaterial).map;
    });
    const like = original as THREE.Texture | null;
    const mats = Object.fromEntries(
      (Object.entries(PALETTES) as [PaletteName, Palette][]).map(([name, p]) => {
        const map = like ? recolour(like.image as CanvasImageSource, like, p.colours) : null;
        const material = new THREE.MeshStandardMaterial({ map, roughness: 0.85, emissive: new THREE.Color("#FFFFFF"), emissiveMap: map, emissiveIntensity: SELF_LIT });
        return [name, p.glow && like ? withWindows(material, glassMask(like, p.glow[0]), p.glow) : material];
      }),
    ) as Kit["mats"];
    const made = { geo, mats };
    kits.set(gltf, made);
    return made;
  }, [gltf]);
  // The time of day: walls light themselves less after dark, and the lit windows glow more.
  useEffect(
    () =>
      onSkyLight((selfLit, lights) => {
        for (const m of Object.values(kit.mats)) {
          m.emissiveIntensity = SELF_LIT * selfLit;
          const w = m.userData.windows as Windows | undefined;
          if (w) w.glow.value = w.day + (w.night - w.day) * lights;
        }
      }),
    [kit],
  );
  return kit;
}

export const BASE = 0.3; // the plinth under a building
export const STOREY = CELL * 0.625; // a cell is 1 x 0.625 x 1, so a storey at this scale is 3.2 m
// Façade styles, picked per building so neighbours differ: [ground floor, upper floors, back].
const STYLES = [
  ["building-window-awnings", "building-windows-sills", "building-windows"],
  ["building-window-large", "building-window-balcony", "building-window"],
  ["building-windows", "building-window-sill", "building-windows"],
] as const;
export const roofHeight = CELL * 0.212; // roof-flat-top's height at this scale
// Window cells on a building: front and back rows, plus two on each side, per storey.
export const kitWindows = (cols: number, floors: number): number => (cols * 2 + 4) * floors;

// A building's walls from kit cells: cols x 2 cells per storey. Every cell carries its windows on its +z face, so
// front cells face out to the quad and back cells are turned round; the door is in the middle of the ground floor.
// The sides get window cells of their own, turned to face out, standing a little proud of the end cells (a shallow
// bay), 78% as wide as a cell so they stay behind the end cells' glass. A flat roof tops every cell, with an air-con
// unit on the back. lit: how many window cells glow, front first, then the sides, then the back, each from the ground
// floor up, so the side you see shows your progress first. state: warm, cooling or cold.
// open: the same building with its front half taken away, for the view inside (Building.tsx puts the classrooms
// there). Everything else stays as it is outside: the back half, the roof, the lit windows.
const SIDE_PROUD = CELL * 0.1 + 0.03;
const BAY = 0.78;
const SIDE_PIECES = ["building-windows", "building-windows-sills"] as const; // [ground, upper]
export const OPEN_WALL = 0.3; // opened up, how thick the front half's end walls are
type Cell = { key: string; piece: string; f: number; front?: boolean; pos: [number, number]; turn: number; scale: number | [number, number, number] };
type ShellProps = { cols: number; floors: number; lit: number; state: "warm" | "cooling" | "cold"; style: number; open?: boolean };
export function KitShell({ cols, floors, lit, state, style, open = false }: ShellProps) {
  const { geo, mats } = useKitPieces();
  const [ground, upper, back] = STYLES[style % STYLES.length] ?? STYLES[0];
  const x = (c: number) => (c - (cols - 1) / 2) * CELL;
  const half = (cols * CELL) / 2;
  const cells: Cell[] = [];
  const add = (row: number, side?: number) => {
    for (let f = 0; f < floors; f++) {
      if (side) {
        for (const r of [1, 0]) {
          // Opened up, the front half has no end cell for the bay to stand on, so only the part that stands proud of
          // the wall is kept: the same windows, set shallower.
          const thin = open && r === 1;
          const pos: [number, number] = [thin ? side * (half + SIDE_PROUD / 2) : x(side < 0 ? 0 : cols - 1) + side * SIDE_PROUD, (r - 0.5) * CELL];
          cells.push({ key: `s${side}${f}${r}`, piece: SIDE_PIECES[f === 0 ? 0 : 1], f, pos, turn: (side * Math.PI) / 2, scale: [CELL * BAY, CELL, thin ? SIDE_PROUD : CELL] });
        }
        continue;
      }
      for (let c = 0; c < cols; c++) {
        const door = row === 1 && f === 0 && c === Math.floor(cols / 2);
        const piece = door ? "building-door-window" : row === 0 ? (f === 0 ? back : upper) : f === 0 ? ground : upper;
        cells.push({ key: `${row}${f}${c}`, piece, f, front: row === 1, pos: [x(c), (row - 0.5) * CELL], turn: row === 1 ? 0 : Math.PI, scale: CELL });
      }
    }
  };
  add(1);
  add(0, 1);
  add(0, -1);
  add(0);
  const cold = state === "cold";
  const glow = state === "cooling" ? mats.cooling : mats.lit;
  const plain = cold ? mats.cold : mats.base;
  // Which windows glow is decided on the whole building, so the ones left standing when it's opened match the outside.
  const shown = cells.map((cell, i) => ({ ...cell, material: i < lit ? (cold ? mats.coldLit : glow) : plain })).filter((cell) => !(open && cell.front));
  if (open) {
    // Plain end walls for the front half, where the end cells stood.
    for (let f = 0; f < floors; f++) {
      for (const side of [-1, 1]) {
        shown.push({ key: `w${side}${f}`, piece: "building-block", f, pos: [side * (half - OPEN_WALL / 2), CELL / 2], turn: 0, scale: [OPEN_WALL, CELL, CELL], material: plain });
      }
    }
  }
  return (
    <group>
      {shown.map(({ key, piece, f, pos, turn, scale, material }) => (
        <mesh key={key} geometry={geo[piece]} material={material} position={[pos[0], BASE + f * STOREY, pos[1]]} rotation-y={turn} scale={scale} castShadow receiveShadow />
      ))}
      {[0, 1].flatMap((row) =>
        Array.from({ length: cols }, (_, c) => (
          <mesh key={`roof${row}${c}`} geometry={geo["roof-flat-top"]} material={plain} position={[x(c), BASE + floors * STOREY, (row - 0.5) * CELL]} scale={CELL} castShadow receiveShadow />
        )),
      )}
      <mesh geometry={geo[style % 2 ? "detail-ac-b" : "detail-ac-a"]} material={plain} position={[x(0) + CELL * 0.15, BASE + floors * STOREY + roofHeight, -CELL * 0.45]} scale={CELL * 0.9} castShadow />
    </group>
  );
}

// ---------- people ----------

// Which bone moves each vertex most (a mini character's bones: root, torso, head, arm-*, leg-*).
function dominantBones(geometry: THREE.BufferGeometry, skeleton: THREE.Skeleton): string[] {
  const si = geometry.getAttribute("skinIndex");
  const sw = geometry.getAttribute("skinWeight");
  return Array.from({ length: si.count }, (_, v) => {
    let best = -1;
    let bone = 0;
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(v, c);
      if (w > best) {
        best = w;
        bone = si.getComponent(v, c);
      }
    }
    return skeleton.bones[bone]?.name ?? "";
  });
}

// Clothes cut from a character's own body mesh, face by face (the prototype's team kit, which the stadium's players
// wear): the shirt (torso and sleeves), shorts, socks and boots, gloves for a keeper and a captain's armband, each
// pushed out a hair along its normals so it sits on top, and a patch on the back of the torso for the shirt's number.
// All keep the body's skinning, so they move with every animation. Cut once per character.
// All twelve characters share one skeleton, modelled in a T-pose: arms straight out along x from the shoulder (0.1 from
// the middle) to the fingertips (0.38), legs straight down from the hip (y 0.176) to the soles. The cuts below are in
// those units; they fall between the meshes' rings of vertices, and every face goes whole to one part.
type Part = "shirt" | "shorts" | "socks" | "boots" | "gloves" | "armband";
// What a character wears: each part's colour, and the number on their back (a texture, drawn by whoever dresses them).
export type Dress = Partial<Record<Part, string>> & { number?: THREE.Texture | null };
const PARTS: readonly Part[] = ["shirt", "shorts", "socks", "boots", "gloves", "armband"];
const SLEEVE = 0.305; // |x|: a sleeve ends by here (each character keeps its own sleeve length)
const HAND = 0.32; // |x|: the hands
const BAND = [0.17, 0.215] as const; // |x|: an armband round the upper left arm, over the sleeve
const HEM = 0.11; // y: the bottom of the shorts
const ANKLE = 0.06; // y: the top of the boots
const PUSH: Record<Part, number> = { shirt: 0.012, shorts: 0.01, socks: 0.008, boots: 0.012, gloves: 0.016, armband: 0.024 }; // of the body's height
type Clothes = Record<Part, THREE.BufferGeometry> & { back: THREE.BufferGeometry };
const CUTS = new WeakMap<THREE.BufferGeometry, Clothes>();
function clothesFor(mesh: THREE.SkinnedMesh): Clothes {
  const g = mesh.geometry;
  const known = CUTS.get(g);
  if (known) return known;
  const bones = dominantBones(g, mesh.skeleton);
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  const skinIndex = g.getAttribute("skinIndex");
  const skinWeight = g.getAttribute("skinWeight");
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  // The files store positions compressed (KHR_mesh_quantization) and fold the way back into the bones' inverse bind
  // matrices. The root bone stands at the origin, so its matrix is exactly that way back.
  const root = mesh.skeleton.bones.findIndex((b) => b.name === "root");
  const toModel = (root >= 0 ? mesh.skeleton.boneInverses[root] : undefined) ?? new THREE.Matrix4();
  const p = new THREE.Vector3();
  const model = Array.from({ length: pos.count }, (_, v) => p.fromBufferAttribute(pos, v).applyMatrix4(toModel).toArray());
  // Each face's part: by the bone most of its corners follow, and how far along the limb it reaches. The armband's
  // faces are the sleeve's too (it goes on over it).
  const faces: (Part | null)[] = [];
  const band: boolean[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!];
    const bone = bones[a] === bones[b] || bones[a] === bones[c] ? bones[a]! : bones[b] === bones[c] ? bones[b]! : bones[a]!;
    const xs = [a, b, c].map((v) => Math.abs(model[v]![0]));
    const [inner, outer] = [Math.min(...xs), Math.max(...xs)];
    const ys = [a, b, c].map((v) => model[v]![1]);
    let part: Part | null = null;
    if (bone === "torso") part = "shirt";
    else if (bone.startsWith("arm")) part = outer <= SLEEVE ? "shirt" : inner >= HAND ? "gloves" : null;
    else if (bone.startsWith("leg")) part = Math.min(...ys) >= HEM ? "shorts" : Math.max(...ys) <= ANKLE ? "boots" : "socks";
    faces.push(part);
    band.push(bone === "arm-left" && inner >= BAND[0] && outer <= BAND[1]);
  }
  g.computeBoundingBox();
  const size = g.boundingBox ? g.boundingBox.max.y - g.boundingBox.min.y : 1;
  const cut = (part: Part) => {
    const push = size * PUSH[part];
    const out = { position: [] as number[], normal: [] as number[], skinIndex: [] as number[], skinWeight: [] as number[] };
    for (let t = 0; t < index.length; t += 3) {
      if (part === "armband" ? !band[t / 3] : faces[t / 3] !== part) continue;
      for (const v of [index[t]!, index[t + 1]!, index[t + 2]!]) {
        const n = [nrm.getX(v), nrm.getY(v), nrm.getZ(v)] as const;
        out.position.push(pos.getX(v) + n[0] * push, pos.getY(v) + n[1] * push, pos.getZ(v) + n[2] * push);
        out.normal.push(...n);
        for (let c = 0; c < 4; c++) {
          out.skinIndex.push(skinIndex.getComponent(v, c));
          out.skinWeight.push(skinWeight.getComponent(v, c));
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(out.position, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(out.normal, 3));
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(out.skinIndex, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(out.skinWeight, 4));
    return geo;
  };
  // The number's patch: a square on the back of the torso, just behind the shirt, following the torso bone (in the
  // file's own units, as the body's geometry is). Seen from behind, x runs right to left, so u does too and the number
  // reads the right way round.
  const torso = Math.max(0, mesh.skeleton.bones.findIndex((b) => b.name === "torso"));
  let [backZ, low, high] = [Infinity, Infinity, -Infinity];
  for (let v = 0; v < pos.count; v++) {
    if (bones[v] !== "torso") continue;
    backZ = Math.min(backZ, pos.getZ(v));
    low = Math.min(low, pos.getY(v));
    high = Math.max(high, pos.getY(v));
  }
  const h = (high - low) * 0.55;
  const cy = low + (high - low) * 0.55;
  const z = backZ - size * 0.03;
  const back = new THREE.BufferGeometry();
  back.setAttribute("position", new THREE.Float32BufferAttribute([h / 2, cy - h / 2, z, -h / 2, cy - h / 2, z, h / 2, cy + h / 2, z, -h / 2, cy + h / 2, z], 3));
  back.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  back.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  back.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(Array.from({ length: 4 }, () => [torso, 0, 0, 0]).flat(), 4));
  back.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => [1, 0, 0, 0]).flat(), 4));
  back.setIndex([0, 1, 2, 1, 3, 2]); // facing -z, out of the character's back
  const clothes = { ...(Object.fromEntries(PARTS.map((part) => [part, cut(part)])) as Record<Part, THREE.BufferGeometry>), back };
  CUTS.set(g, clothes);
  return clothes;
}

// One of Kenney's mini characters (variant 0 to 11), animated: idle, walk, sprint, sit, emote-yes, jump, fall, crouch,
// attack-kick-right, interact-right and more. Change what they're doing through the ref (play(name, speed, once)); the
// clip blends over in a moment, and a clip played once holds its last pose. offset: seconds into the first clip, so a
// crowd doesn't move in step. dress: clothes in colours of their own (the coach's training top, a team kit with its
// number), set once per character.
export type PersonApi = { play: (name: string, timeScale?: number, once?: boolean) => void };
export const YOU_VARIANT = 2; // which of the characters is you: on the campus, and in goal for you in the stadium
type PersonProps = { variant?: number; action?: string; speed?: number; offset?: number; scale?: number; dress?: Dress };
export const KitPerson = forwardRef<PersonApi, PersonProps>(function KitPerson({ variant = 0, action = "idle", speed = 1, offset = 0, scale = 3, dress }, ref) {
  const { scene } = useModel(PEOPLE[variant % PEOPLE.length] ?? PEOPLE[0]!);
  const { animations } = useModel(ANIMS);
  const { model, materials } = useMemo(() => {
    const m = cloneSkinned(scene);
    const bodies: THREE.SkinnedMesh[] = [];
    m.traverse((o) => {
      if (isMesh(o) || isSkinned(o)) o.castShadow = true;
      if (isSkinned(o) && /body/i.test(o.name)) bodies.push(o);
    });
    const made: THREE.Material[] = [];
    for (const body of dress ? bodies : []) {
      const clothes = clothesFor(body);
      const worn: [THREE.BufferGeometry, THREE.Material][] = [];
      for (const part of PARTS) {
        const colour = dress?.[part];
        if (colour) worn.push([clothes[part], new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8 })]);
      }
      if (dress?.number) worn.push([clothes.back, new THREE.MeshBasicMaterial({ map: dress.number, transparent: true, depthWrite: false, toneMapped: false })]);
      for (const [geometry, material] of worn) {
        const layer = new THREE.SkinnedMesh(geometry, material);
        layer.castShadow = true;
        layer.position.copy(body.position);
        layer.quaternion.copy(body.quaternion);
        layer.scale.copy(body.scale);
        layer.bind(body.skeleton, body.bindMatrix);
        body.parent?.add(layer);
        made.push(material);
      }
    }
    return { model: m, materials: made };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clothes are put on once per character (a new one: a new key)
  }, [scene]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const current = useRef<THREE.AnimationAction | null>(null);
  const api = useMemo<PersonApi>(
    () => ({
      play(name, timeScale = 1, once = false) {
        const clip = animations.find((a) => a.name === name);
        if (!clip) return;
        const next = mixer.clipAction(clip);
        next.timeScale = timeScale;
        const loop = once ? THREE.LoopOnce : THREE.LoopRepeat;
        if (current.current === next && next.loop === loop) return;
        next.setLoop(loop, Infinity);
        next.clampWhenFinished = once;
        next.reset().play();
        if (current.current && current.current !== next) next.crossFadeFrom(current.current, 0.15, false);
        current.current = next;
      },
    }),
    [mixer, animations],
  );
  useImperativeHandle(ref, () => api, [api]);
  useEffect(() => {
    api.play(action, speed);
    if (offset && current.current) current.current.time = offset % current.current.getClip().duration;
  }, [api, action, speed, offset]);
  useEffect(() => () => void mixer.stopAllAction(), [mixer]);
  useFrame((_, dt) => mixer.update(Math.min(dt, 0.1)));
  return <primitive object={model} scale={scale} />;
});

// ---------- crowds ----------

// Fans for the stadium (the prototype's): the first six characters baked once into still poses, standing and mid-jump
// with their arms up, so a whole bowl draws as a few instanced meshes. Each pose comes with its shirt as a layer of its
// own (the clothes cut above), which the crowd colours fan by fan for the team they support.
export const FAN_VARIANTS = 6;
const POSES = [
  ["idle", 0],
  ["jump", 0.2],
] as const;
export type Fan = { body: THREE.BufferGeometry; shirt: THREE.BufferGeometry; material: THREE.Material };
// Where a skinned mesh's vertices are in this pose (in the model's space), face by face: positions, and uvs if wanted.
function posed(mesh: THREE.SkinnedMesh, positions: number[], uvs?: number[]): void {
  const g = mesh.geometry;
  const uv = g.getAttribute("uv");
  const count = g.getAttribute("position").count;
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: count }, (_, i) => i);
  const p = new THREE.Vector3();
  for (const v of index) {
    positions.push(...mesh.getVertexPosition(v, p).applyMatrix4(mesh.matrixWorld).toArray());
    if (uvs && uv) uvs.push(uv.getX(v), uv.getY(v));
  }
}
function bake(scene: THREE.Object3D, clip: THREE.AnimationClip | undefined, time: number): Fan {
  const model = cloneSkinned(scene);
  const mixer = new THREE.AnimationMixer(model);
  if (clip) {
    mixer.clipAction(clip).play();
    mixer.setTime(time);
  }
  model.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  const shirt: number[] = [];
  let material: THREE.Material | null = null;
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((o) => void (isSkinned(o) && meshes.push(o)));
  for (const mesh of meshes) {
    material ??= Array.isArray(mesh.material) ? (mesh.material[0] ?? null) : mesh.material;
    const positions: number[] = [];
    const uvs: number[] = [];
    posed(mesh, positions, uvs);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    parts.push(geo);
    if (!/body/i.test(mesh.name)) continue;
    // The shirt as worn in this pose: its layer bound to the body's skeleton, as KitPerson dresses a character.
    const layer = new THREE.SkinnedMesh(clothesFor(mesh).shirt);
    layer.position.copy(mesh.position);
    layer.quaternion.copy(mesh.quaternion);
    layer.scale.copy(mesh.scale);
    layer.bind(mesh.skeleton, mesh.bindMatrix);
    mesh.parent?.add(layer);
    layer.updateMatrixWorld(true);
    posed(layer, shirt);
    layer.removeFromParent();
  }
  const body = mergeGeometries(parts) ?? new THREE.BufferGeometry();
  body.computeVertexNormals();
  parts.forEach((g) => g.dispose());
  const shirtGeo = new THREE.BufferGeometry();
  shirtGeo.setAttribute("position", new THREE.Float32BufferAttribute(shirt, 3));
  shirtGeo.computeVertexNormals();
  mixer.stopAllAction();
  return { body, shirt: shirtGeo, material: material ?? new THREE.MeshStandardMaterial() };
}
const FANS = new WeakMap<object, Fan[][]>();
// [variant][pose]: { body, shirt, material }, baked once per page.
export function useFans(): Fan[][] {
  const people = useGLTF(PEOPLE.slice(0, FAN_VARIANTS), false, false);
  const { animations } = useModel(ANIMS);
  return useMemo(() => {
    const first = people[0];
    const known = first && FANS.get(first);
    if (known) return known;
    const baked = people.map((gltf) => POSES.map(([name, t]) => bake(gltf.scene, animations.find((a) => a.name === name), t)));
    if (first) FANS.set(first, baked);
    return baked;
  }, [people, animations]);
}

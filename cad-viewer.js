import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const OCCT_CDN_BASE = "https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/";
let occtModulePromise = null;

async function getOcctModule() {
  if (!occtModulePromise) {
    occtModulePromise = (async () => {
      if (typeof window.occtimportjs !== "function") {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = `${OCCT_CDN_BASE}occt-import-js.js`;
          script.async = true;
          script.onload = () => {
            if (typeof window.occtimportjs === "function") resolve();
            else reject(new Error("The STEP engine loaded, but its initializer was not found."));
          };
          script.onerror = () => {
            script.remove();
            reject(new Error("The STEP engine could not be downloaded. Check your internet connection and reload the page."));
          };
          document.head.appendChild(script);
        });
      }
      return window.occtimportjs({
        locateFile: (path) => path.endsWith(".wasm") ? `${OCCT_CDN_BASE}${path}` : path
      });
    })().catch((error) => {
      occtModulePromise = null;
      throw error;
    });
  }
  return occtModulePromise;
}

async function parseStepFile(buffer, filename) {
  const occt = await getOcctModule();
  let result;
  try {
    result = occt.ReadStepFile(new Uint8Array(buffer), {
      linearUnit: "millimeter",
      linearDeflectionType: "bounding_box_ratio",
      linearDeflection: 0.001,
      angularDeflection: 0.2
    });
  } catch (error) {
    throw new Error(`STEP parsing failed: ${error.message || String(error)}`);
  }

  if (!result?.success || !Array.isArray(result.meshes) || result.meshes.length === 0) {
    throw new Error("The STEP file did not produce any displayable solids. Re-export it as STEP AP214/AP242 or upload an STL/GLB export.");
  }

  const group = new THREE.Group();
  group.name = filename || "STEP model";
  let meshCount = 0;

  for (const sourceMesh of result.meshes) {
    const positions = sourceMesh.attributes?.position?.array;
    const indices = sourceMesh.index?.array;
    if (!positions || positions.length < 9 || !indices || indices.length < 3) continue;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    if (sourceMesh.attributes?.normal?.array?.length) {
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(sourceMesh.attributes.normal.array, 3));
    } else {
      geometry.computeVertexNormals();
    }
    geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(indices), 1));
    geometry.computeBoundingSphere();

    const rgb = Array.isArray(sourceMesh.color) && sourceMesh.color.length >= 3
      ? sourceMesh.color
      : [0.61, 0.72, 0.80];
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(rgb[0], rgb[1], rgb[2]),
      metalness: 0.25,
      roughness: 0.48,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = sourceMesh.name || `Solid ${meshCount + 1}`;
    group.add(mesh);
    meshCount += 1;
  }

  if (meshCount === 0) {
    throw new Error("The STEP file was read, but no renderable triangles were produced. Try exporting the part as STL or GLB.");
  }
  return group;
}

export class CadViewer {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#101a24");
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 100000);
    this.camera.position.set(3.5, 2.8, 4.5);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xddeeff, 0x28313a, 2.0));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(5, 8, 6);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x7ea9cd, 1.1);
    fill.position.set(-6, 2, -4);
    this.scene.add(fill);
    this.grid = new THREE.GridHelper(10, 20, 0x446174, 0x263b4b);
    this.grid.position.y = -0.002;
    this.scene.add(this.grid);

    this.model = null;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.animate = this.animate.bind(this);
    this.frame = requestAnimationFrame(this.animate);
    this.resize();
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  animate() {
    this.frame = requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  clearModel() {
    if (!this.model) return;
    this.scene.remove(this.model);
    this.model.traverse((node) => {
      if (node.geometry) node.geometry.dispose();
      if (node.material) {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((mat) => mat.dispose());
      }
    });
    this.model = null;
  }

  async load(file) {
    this.clearModel();
    const ext = file.name.split(".").pop().toLowerCase();
    const buffer = await file.arrayBuffer();
    let object;
    if (ext === "stl") {
      const geometry = new STLLoader().parse(buffer);
      geometry.computeVertexNormals();
      object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x9bb7c8, metalness: 0.42, roughness: 0.38 }));
    } else if (ext === "obj") {
      object = new OBJLoader().parse(new TextDecoder().decode(buffer));
      object.traverse((node) => {
        if (node.isMesh) {
          node.material = new THREE.MeshStandardMaterial({ color: 0x9bb7c8, metalness: 0.28, roughness: 0.48 });
          if (node.geometry && !node.geometry.attributes.normal) node.geometry.computeVertexNormals();
        }
      });
    } else if (ext === "ply") {
      const geometry = new PLYLoader().parse(buffer);
      geometry.computeVertexNormals();
      const hasColors = Boolean(geometry.getAttribute("color"));
      object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: hasColors ? 0xffffff : 0x9bb7c8, vertexColors: hasColors, metalness: 0.2, roughness: 0.5 }));
    } else if (ext === "3mf") {
      object = new ThreeMFLoader().parse(buffer);
      object.rotation.x = -Math.PI / 2; // 3MF CAD coordinates are commonly Z-up.
    } else if (ext === "glb" || ext === "gltf") {
      const loader = new GLTFLoader();
      const parsed = await new Promise((resolve, reject) => loader.parse(buffer, "", (gltf) => resolve(gltf), reject));
      object = parsed.scene;
    } else if (ext === "step" || ext === "stp") {
      object = await parseStepFile(buffer, file.name);
    } else {
      throw new Error(`.${ext} is not supported. Export the model as STEP, STL or GLB, then upload the exported file.`);
    }
    object.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        if (node.material && !Array.isArray(node.material)) {
          node.material.side = THREE.DoubleSide;
          node.material.needsUpdate = true;
        }
      }
    });
    this.model = object;
    this.scene.add(object);
    this.fit();
    return object;
  }

  fit() {
    if (!this.model) return;
    const box = new THREE.Box3().setFromObject(this.model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.model.position.sub(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.01);
    const fov = this.camera.fov * Math.PI / 180;
    let distance = Math.abs(maxDim / (2 * Math.tan(fov / 2)));
    distance *= 1.8;
    this.camera.near = Math.max(distance / 1000, 0.001);
    this.camera.far = Math.max(distance * 100, 1000);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(distance, distance * 0.72, distance * 1.18);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.grid.scale.setScalar(Math.max(1, maxDim / 10));
  }

  reset() {
    this.camera.position.set(3.5, 2.8, 4.5);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    if (this.model) this.fit();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.clearModel();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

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
    } else {
      throw new Error(`.${ext} is not directly viewable here. Export STEP/STP as STL or GLB, then upload the exported file.`);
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

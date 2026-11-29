    import * as THREE from "three";
    import { OrbitControls } from "three/addons/controls/OrbitControls.js";

    const $ = (id) => document.getElementById(id);
    const datasets = [];
    const COLORS = [0x79d6c1, 0xf0ae66];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#101a24");
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 1e8);
    camera.position.set(220, 170, 240);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    $("stage").appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    scene.add(new THREE.HemisphereLight(0xe4f2ff, 0x27313b, 2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);
    const grid = new THREE.GridHelper(100, 20, 0x496273, 0x283c4b);
    grid.position.y = 0;
    scene.add(grid);
    const axes = new THREE.AxesHelper(10);
    scene.add(axes);

    const pad = new THREE.Group();
    const padMaterial = new THREE.LineBasicMaterial({ color: 0xff625e });
    const crossA = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-8, 0.08, 0), new THREE.Vector3(8, 0.08, 0)]);
    const crossB = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.08, -8), new THREE.Vector3(0, 0.08, 8)]);
    pad.add(new THREE.Line(crossA, padMaterial), new THREE.Line(crossB, padMaterial));
    const padCenter = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff625e }));
    padCenter.position.y = 0.12;
    pad.add(padCenter);
    scene.add(pad);

    let activeDataset = 0;
    let currentIndex = 0;
    let playing = false;
    let lastFrame = 0;
    let activeRocket = null;

    function parseCsv(text, delimiter) {
      const rows = [];
      let row = [], cell = "", quoted = false;
      const input = text.replace(/^\uFEFF/, "");
      for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        if (ch === '"' && quoted && input[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = !quoted;
        else if (ch === delimiter && !quoted) { row.push(cell.trim()); cell = ""; }
        else if ((ch === "\n" || ch === "\r") && !quoted) {
          if (ch === "\r" && input[i + 1] === "\n") i++;
          row.push(cell.trim()); cell = "";
          if (row.some((value) => value !== "")) rows.push(row);
          row = [];
        } else cell += ch;
      }
      row.push(cell.trim());
      if (row.some((value) => value !== "")) rows.push(row);
      if (rows.length < 2) throw new Error("The CSV must contain a header and at least one data row.");
      const headers = rows[0].map((h) => h.trim().toLowerCase());
      const index = Object.fromEntries(headers.map((h, i) => [h, i]));
      for (const key of ["x", "y", "z"]) if (!(key in index)) throw new Error(`Missing required column: ${key}`);
      const number = (r, key, fallback = null) => {
        if (!(key in index)) return fallback;
        const value = Number(r[index[key]]);
        return Number.isFinite(value) ? value : fallback;
      };
      return rows.slice(1).map((r, i) => ({
        t: number(r, "time", number(r, "t", i)),
        x: number(r, "x"), y: number(r, "y"), z: number(r, "z"),
        vx: number(r, "vx"), vy: number(r, "vy"), vz: number(r, "vz"),
        mass: number(r, "mass"), thrust: number(r, "thrust"),
        phase: ("phase" in index ? r[index.phase] : "") || "—"
      })).filter((p) => [p.x, p.y, p.z].every(Number.isFinite));
    }

    function scenePoint(p) { return new THREE.Vector3(p.x, p.z, p.y); }
    function makeRocket(color) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 3.2, 12), new THREE.MeshStandardMaterial({ color, metalness: 0.25, roughness: 0.42 }));
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.5, 12), new THREE.MeshStandardMaterial({ color: 0xe8edf0, metalness: 0.15, roughness: 0.45 }));
      nose.position.y = 2.35;
      group.add(body, nose);
      return group;
    }

    function clearDatasets() {
      for (const data of datasets) {
        scene.remove(data.group);
        data.group.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
            materials.forEach((m) => m.dispose());
          }
        });
      }
      datasets.length = 0;
      activeRocket = null;
    }

    function addDataset(name, points, color) {
      const group = new THREE.Group();
      const points3 = points.map(scenePoint);
      const geometry = new THREE.BufferGeometry().setFromPoints(points3);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, linewidth: 2 }));
      group.add(line);

      const ignitionIndex = Math.max(0, points.findIndex((p, i) => /ignition|burn|powered/i.test(p.phase) || (i > 0 && /coast/i.test(points[i - 1].phase) && /burn|powered/i.test(p.phase))));
      const ignition = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff625e }));
      ignition.position.copy(points3[ignitionIndex]);
      group.add(ignition);
      const rocket = makeRocket(color);
      rocket.position.copy(points3[0]);
      group.add(rocket);
      scene.add(group);
      datasets.push({ name, points, group, rocket, ignitionIndex, color });
    }

    function fitView() {
      if (!datasets.length) return;
      const bounds = new THREE.Box3();
      for (const data of datasets) for (const point of data.points) bounds.expandByPoint(scenePoint(point));
      bounds.expandByPoint(new THREE.Vector3(0, 0, 0));
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 10);
      const distance = maxDim * 1.9;
      camera.position.copy(center).add(new THREE.Vector3(distance, distance * 0.75, distance));
      camera.near = Math.max(distance / 10000, 0.001);
      camera.far = Math.max(distance * 100, 10000);
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.update();
      grid.scale.setScalar(Math.max(1, maxDim / 100));
      axes.scale.setScalar(Math.max(1, maxDim / 10));
      pad.scale.setScalar(Math.max(1, maxDim / 100));
    }

    function updateTelemetry() {
      const data = datasets[activeDataset];
      if (!data) return;
      const index = Math.min(data.points.length - 1, Math.max(0, Math.round(currentIndex)));
      const p = data.points[index];
      data.rocket.position.copy(scenePoint(p));
      const velocity = new THREE.Vector3(p.vx ?? 0, p.vz ?? 0, p.vy ?? 0);
      if (velocity.lengthSq() > 1e-8) data.rocket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), velocity.normalize());
      $("timeValue").textContent = Number.isFinite(p.t) ? p.t.toFixed(3) : "—";
      $("phaseValue").textContent = p.phase || "—";
      $("positionValue").textContent = `${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
      $("velocityValue").textContent = [p.vx, p.vy, p.vz].every(Number.isFinite) ? `${p.vx.toFixed(2)}, ${p.vy.toFixed(2)}, ${p.vz.toFixed(2)}` : "—";
      $("massValue").textContent = Number.isFinite(p.mass) ? p.mass.toFixed(2) : "—";
      $("thrustValue").textContent = Number.isFinite(p.thrust) ? p.thrust.toFixed(1) : "—";
      $("sampleSlider").max = String(data.points.length - 1);
      $("sampleSlider").value = String(index);
      $("sampleLabel").textContent = `${index + 1} / ${data.points.length}`;
    }

    function updateDatasetOptions() {
      const select = $("datasetSelect");
      select.replaceChildren();
      datasets.forEach((data, i) => {
        const option = document.createElement("option");
        option.value = String(i);
        option.textContent = data.name;
        select.append(option);
      });
      select.disabled = !datasets.length;
      $("playButton").disabled = !datasets.length;
      $("resetButton").disabled = !datasets.length;
      $("fitButton").disabled = !datasets.length;
      $("sampleSlider").disabled = !datasets.length;
      $("emptyState").style.display = datasets.length ? "none" : "grid";
    }

    async function loadFiles(files) {
      const selected = Array.from(files).slice(0, 2);
      if (!selected.length) return;
      playing = false;
      $("playButton").textContent = "PLAY";
      $("loadStatus").textContent = "Reading trajectory files…";
      clearDatasets();
      try {
        for (const file of selected) {
          const delimiter = file.name.toLowerCase().endsWith(".tsv") ? "\t" : ",";
          const points = parseCsv(await file.text(), delimiter);
          if (points.length < 2) throw new Error(`${file.name} must contain at least two valid trajectory rows.`);
          addDataset(file.name, points, COLORS[datasets.length]);
        }
        activeDataset = 0;
        currentIndex = 0;
        updateDatasetOptions();
        fitView();
        updateTelemetry();
        $("loadStatus").textContent = `${datasets.length} trajectory dataset(s) loaded successfully.`;
      } catch (error) {
        clearDatasets();
        updateDatasetOptions();
        $("loadStatus").textContent = error.message || "Could not read the trajectory file.";
      }
    }

    function animate(time) {
      requestAnimationFrame(animate);
      if (playing && datasets[activeDataset]) {
        if (lastFrame) {
          const data = datasets[activeDataset];
          currentIndex += (time - lastFrame) / 100 * Number($("speedSelect").value);
          if (currentIndex >= data.points.length - 1) {
            currentIndex = data.points.length - 1;
            playing = false;
            $("playButton").textContent = "PLAY";
          }
          updateTelemetry();
        }
        lastFrame = time;
      } else lastFrame = 0;
      controls.update();
      renderer.render(scene, camera);
    }

    function resize() {
      const width = Math.max(1, $("stage").clientWidth);
      const height = Math.max(1, $("stage").clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    }
    new ResizeObserver(resize).observe($("stage"));
    window.addEventListener("resize", resize);
    resize();
    requestAnimationFrame(animate);

    $("fileInput").addEventListener("change", (event) => loadFiles(event.target.files));
    $("datasetSelect").addEventListener("change", () => {
      activeDataset = Number($("datasetSelect").value);
      currentIndex = 0;
      updateTelemetry();
    });
    $("sampleSlider").addEventListener("input", () => {
      playing = false;
      $("playButton").textContent = "PLAY";
      currentIndex = Number($("sampleSlider").value);
      updateTelemetry();
    });
    $("playButton").addEventListener("click", () => {
      if (!datasets.length) return;
      const data = datasets[activeDataset];
      if (currentIndex >= data.points.length - 1) currentIndex = 0;
      playing = !playing;
      $("playButton").textContent = playing ? "PAUSE" : "PLAY";
    });
    $("resetButton").addEventListener("click", () => {
      playing = false;
      currentIndex = 0;
      $("playButton").textContent = "PLAY";
      updateTelemetry();
    });
    $("fitButton").addEventListener("click", fitView);

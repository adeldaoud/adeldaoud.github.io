/* ==========================================================================
   AI and Global Development Lab — Hazard & Household Wealth Globe
   Linköping University & Chalmers University of Technology
   Main Application Logic (Three.js + H3 + Spatial Exposure Engine)
   ========================================================================== */

(function () {
  "use strict";

  // --------------------------------------------------------------------------
  // 1. Constants & State
  // --------------------------------------------------------------------------
  const GLOBE_RADIUS = 100;
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  const PERIODS = (window.LAB_WEALTH_H3_R3 && window.LAB_WEALTH_H3_R3.periods) || [
    "1990-1992", "1993-1995", "1996-1998", "1999-2001", "2002-2004",
    "2005-2007", "2008-2010", "2011-2013", "2014-2016", "2017-2019"
  ];

  const state = {
    periodIdx: 9,              // Default: 2017-2019 (most recent period)
    wealthMode: "iwi",         // "iwi" (sequential 0-100) | "change" (diverging vs 1990-1992)
    h3Res: 3,                  // 3 (default, 2,023 cells) | 4 (9,813 cells)
    extrudeByPoverty: true,    // Extrude 3D height by (100 - IWI)
    showWealth: true,
    showFires: true,
    fireFilter: "all",         // "all" | "D" | "N"
    showQuakes: true,
    showBorders: true,
    showTerminator: true,
    autoRotate: true,

    // Timeline playback
    isPlayingTimeline: false,
    timelineTimer: null,

    // Earthquake 30s week replay
    isReplayingQuakes: false,
    replayStartWallMs: 0,
    replayDurationMs: 30000,
    quakeMinTimeMs: 0,
    quakeMaxTimeMs: 0,

    // Camera spherical coordinates (framed on Africa initially)
    camLat: 2.5,
    camLng: 20.5,
    camDist: 282,
    targetLat: 2.5,
    targetLng: 20.5,
    targetDist: 282,
    userZoomed: false,

    // Interaction state
    isDragging: false,
    dragMoved: false,
    pointerDownX: 0,
    pointerDownY: 0,
    lastPointerX: 0,
    lastPointerY: 0,

    // Hover & pinned selection
    hoveredItem: null,
    pinnedItem: null,

    // Hotspots list mode & search
    listMode: "poorest",       // "poorest" | "quakes"
    searchQuery: ""
  };

  // Parsed & indexed datasets
  let r3Cells = [];
  let r4Cells = [];
  let r3Map = new Map();
  let r4Map = new Map();
  let firesData = [];
  let quakesData = [];
  let countriesFeatures = [];
  let africanCountries = [];

  // Precomputed per-cell hazard counts & quintiles
  let r3FireCounts = null;
  let r3QuakeCounts = null;
  let r4FireCounts = null;
  let r4QuakeCounts = null;

  // Three.js objects
  let renderer, scene, camera;
  let earthMesh, atmosphereMesh, terminatorGroup, bordersLine;
  let hexMesh, hexWireMesh, highlightHexLine;
  let firesPoints, firesMaterial;
  let quakesMesh, quakesMaterial;

  // Geometry lookup tables for fast updates
  let hexGeometryMeta = null;
  let startWallTime = performance.now();

  // --------------------------------------------------------------------------
  // 2. Coordinate & Colour Helpers
  // --------------------------------------------------------------------------
  function latLngToVec3(lat, lng, radius) {
    const r = radius !== undefined ? radius : GLOBE_RADIUS;
    const phi = (90 - lat) * DEG2RAD;
    const theta = (lng + 180) * DEG2RAD;
    const sinPhi = Math.sin(phi);
    return new THREE.Vector3(
      -r * Math.cos(theta) * sinPhi,
       r * Math.cos(phi),
       r * Math.sin(theta) * sinPhi
    );
  }

  function latLngToXYZ(lat, lng, radius, outArr, offset) {
    const phi = (90 - lat) * DEG2RAD;
    const theta = (lng + 180) * DEG2RAD;
    const sinPhi = Math.sin(phi);
    outArr[offset]     = -radius * Math.cos(theta) * sinPhi;
    outArr[offset + 1] =  radius * Math.cos(phi);
    outArr[offset + 2] =  radius * Math.sin(theta) * sinPhi;
  }

  function vec3ToLatLng(vec) {
    const r = vec.length();
    if (r === 0) return { lat: 0, lng: 0 };
    const lat = 90 - Math.acos(Math.max(-1, Math.min(1, vec.y / r))) * RAD2DEG;
    const lng = Math.atan2(-vec.z, vec.x) * RAD2DEG;
    return { lat, lng };
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerpColorRGB(stops, t) {
    const tc = clamp(t, 0, 1);
    const n = stops.length - 1;
    const scaled = tc * n;
    const idx = Math.min(n - 1, Math.floor(scaled));
    const frac = scaled - idx;
    const c0 = stops[idx];
    const c1 = stops[idx + 1];
    return [
      lerp(c0[0], c1[0], frac),
      lerp(c0[1], c1[1], frac),
      lerp(c0[2], c1[2], frac)
    ];
  }

  // One-hue sequential scale for IWI (0 to 100, mapped over 10..58 active domain)
  // Monochromatic Cerulean-Cyan ramp: dark abyssal slate-teal -> luminous ice-cyan
  const WEALTH_SEQ_STOPS = [
    [0.047, 0.145, 0.215], // #0c2537 (IWI <= 10, Poorest)
    [0.078, 0.278, 0.396], // #144765 (IWI ~ 20)
    [0.125, 0.459, 0.620], // #20759e (IWI ~ 32)
    [0.267, 0.690, 0.855], // #44b0da (IWI ~ 45)
    [0.675, 0.937, 1.000]  // #acefff (IWI >= 58, Richest)
  ];

  // Two-hue diverging scale for Change since 1990-1992 (dIWI)
  // Rust-Brown (decline) <-> Neutral Mid-Grey (little/no change, e.g. Congo basin) <-> Green-Teal (gain)
  const CHANGE_NEG_STOPS = [
    [0.690, 0.282, 0.133], // #b04822 (<= -7.5 strong decline: rust-terracotta)
    [0.588, 0.353, 0.247], // #965a3f (-4.0 moderate decline: warm brown)
    [0.420, 0.447, 0.502]  // #6b7280 (-1.8 neutral grey threshold)
  ];

  const CHANGE_NEUTRAL_RGB = [0.420, 0.447, 0.502]; // #6b7280 (Distinct neutral grey for -1.8 .. +2.2)

  const CHANGE_POS_STOPS = [
    [0.420, 0.447, 0.502], // #6b7280 (+2.2 neutral grey threshold)
    [0.247, 0.514, 0.439], // #3f8370 (+7.0 modest gain: sage green)
    [0.165, 0.659, 0.506], // #2aa881 (+15.0 strong gain: green-teal)
    [0.447, 0.878, 0.722]  // #72e0b8 (+26.0+ high gain: bright mint-teal)
  ];

  function getWealthColorRGB(cell, periodIdx, mode) {
    const val = cell.iwi[periodIdx];
    if (val === null || val === undefined) return [0.18, 0.22, 0.28];
    if (mode === "change") {
      const base = cell.iwi[0];
      if (base === null || base === undefined) return CHANGE_NEUTRAL_RGB;
      const diff = val - base;
      // Places with little or no change (e.g. much of the Congo basin, |diff| <= ~2) stand out as neutral grey
      if (diff >= -1.8 && diff <= 2.2) {
        return CHANGE_NEUTRAL_RGB;
      } else if (diff < -1.8) {
        const t = clamp((diff + 7.5) / 5.7, 0, 1);
        return lerpColorRGB(CHANGE_NEG_STOPS, t);
      } else {
        const t = clamp((diff - 2.2) / 23.8, 0, 1);
        return lerpColorRGB(CHANGE_POS_STOPS, t);
      }
    } else {
      const t = clamp((val - 10) / 48, 0, 1);
      return lerpColorRGB(WEALTH_SEQ_STOPS, t);
    }
  }

  function getCellTopRadius(cell, periodIdx) {
    if (!state.extrudeByPoverty) return GLOBE_RADIUS + 0.24;
    const val = cell.iwi[periodIdx];
    if (val === null || val === undefined) return GLOBE_RADIUS + 0.24;
    // Extrude by poverty (100 - IWI): poorer cells rise higher
    const povertyNorm = clamp((68 - val) / 58, 0, 1);
    return GLOBE_RADIUS + 0.24 + Math.pow(povertyNorm, 1.35) * 3.1;
  }

  // Earthquake depth colour (colour-blind safe & distinct from green-teal change scale:
  // Sky-Blue <70km, Indigo 70-300km, Orchid >300km)
  function getQuakeDepthColorRGB(depthKm) {
    if (depthKm < 70) {
      return [0.220, 0.741, 0.973]; // #38bdf8 (Shallow)
    } else if (depthKm <= 300) {
      return [0.506, 0.549, 0.973]; // #818cf8 (Intermediate)
    } else {
      return [0.910, 0.475, 0.976]; // #e879f9 (Deep)
    }
  }

  function getQuakeDepthHex(depthKm) {
    if (depthKm < 70) return "#38bdf8";
    if (depthKm <= 300) return "#818cf8";
    return "#e879f9";
  }

  // --------------------------------------------------------------------------
  // 3. Data Parsing & Spatial Indexing
  // --------------------------------------------------------------------------
  function pointInRing(lat, lng, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > lat) !== (yj > lat)) &&
        (lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function findCountryName(lat, lng) {
    for (let i = 0; i < countriesFeatures.length; i++) {
      const f = countriesFeatures[i];
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon") {
        if (pointInRing(lat, lng, g.coordinates[0])) return f.properties.name;
      } else if (g.type === "MultiPolygon") {
        for (let p = 0; p < g.coordinates.length; p++) {
          if (pointInRing(lat, lng, g.coordinates[p][0])) return f.properties.name;
        }
      }
    }
    // Coastal / island fallback to nearest African country outline vertex
    let bestName = "Africa";
    let bestDist = 36;
    for (let i = 0; i < africanCountries.length; i++) {
      const f = africanCountries[i];
      const g = f.geometry;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      for (let p = 0; p < polys.length; p++) {
        const ring = polys[p][0];
        for (let k = 0; k < ring.length; k++) {
          const dx = lng - ring[k][0];
          const dy = lat - ring[k][1];
          const d2 = dx * dx + dy * dy;
          if (d2 < bestDist) {
            bestDist = d2;
            bestName = f.properties.name;
          }
        }
      }
    }
    return bestName;
  }

  function initData() {
    countriesFeatures = (window.COUNTRIES_110M && window.COUNTRIES_110M.features) || [];
    africanCountries = countriesFeatures.filter(f => f.properties && f.properties.continent === "Africa");

    r3Cells = (window.LAB_WEALTH_H3_R3 && window.LAB_WEALTH_H3_R3.cells) || [];
    r4Cells = (window.LAB_WEALTH_H3_R4 && window.LAB_WEALTH_H3_R4.cells) || [];

    r3Cells.forEach((c, idx) => {
      c.idx = idx;
      c.res = 3;
      c.country = findCountryName(c.lat, c.lng);
      r3Map.set(c.h3, idx);
    });

    const hasH3 = typeof window.h3 !== "undefined" && typeof window.h3.cellToParent === "function";
    r4Cells.forEach((c, idx) => {
      c.idx = idx;
      c.res = 4;
      r4Map.set(c.h3, idx);
      if (hasH3) {
        try {
          const parentH3 = window.h3.cellToParent(c.h3, 3);
          const pIdx = r3Map.get(parentH3);
          c.country = pIdx !== undefined ? r3Cells[pIdx].country : "Africa";
        } catch (e) {
          c.country = "Africa";
        }
      } else {
        c.country = "Africa";
      }
    });

    // Parse 24h Fires CSV
    firesData = [];
    if (window.FIRMS_MODIS_24H_CSV) {
      const lines = window.FIRMS_MODIS_24H_CSV.trim().split(/\r?\n/);
      // header: latitude,longitude,brightness,scan,track,acq_date,acq_time,satellite,confidence,version,bright_t31,frp,daynight
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const p = line.split(",");
        if (p.length < 13) continue;
        const lat = parseFloat(p[0]);
        const lng = parseFloat(p[1]);
        if (isNaN(lat) || isNaN(lng)) continue;
        const brightness = parseFloat(p[2]) || 300;
        const acqDate = p[5];
        const acqTime = p[6].padStart(4, "0");
        const sat = p[7] === "T" ? "Terra" : p[7] === "A" ? "Aqua" : p[7];
        const conf = parseInt(p[8], 10) || 0;
        const frp = parseFloat(p[11]) || 0;
        const daynight = p[12].trim();

        let r3Idx = -1;
        let r4Idx = -1;
        if (lat >= -36 && lat <= 38.5 && lng >= -26 && lng <= 64 && typeof window.h3 !== "undefined") {
          const h3r3 = window.h3.latLngToCell(lat, lng, 3);
          if (r3Map.has(h3r3)) r3Idx = r3Map.get(h3r3);
          const h3r4 = window.h3.latLngToCell(lat, lng, 4);
          if (r4Map.has(h3r4)) r4Idx = r4Map.get(h3r4);
        }

        firesData.push({
          id: i,
          lat,
          lng,
          brightness,
          acqDate,
          acqTime: acqTime.slice(0, 2) + ":" + acqTime.slice(2) + " UTC",
          satellite: sat,
          confidence: conf,
          frp,
          daynight,
          r3Idx,
          r4Idx
        });
      }
    }

    // Parse 7d Earthquakes GeoJSON
    if (window.USGS_QUAKES_WEEK && window.USGS_QUAKES_WEEK.features) {
      ingestQuakesGeoJSON(window.USGS_QUAKES_WEEK);
    }

    recomputeCellHazardCounts();
  }

  function ingestQuakesGeoJSON(geojson) {
    const features = (geojson && geojson.features) || [];
    const parsed = [];
    let minT = Infinity;
    let maxT = -Infinity;

    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      if (!f || !f.geometry || !f.geometry.coordinates) continue;
      const coords = f.geometry.coordinates;
      const lng = parseFloat(coords[0]);
      const lat = parseFloat(coords[1]);
      const depth = parseFloat(coords[2]) || 0;
      const props = f.properties || {};
      const mag = parseFloat(props.mag) || 2.5;
      const timeMs = props.time || Date.now();
      if (timeMs < minT) minT = timeMs;
      if (timeMs > maxT) maxT = timeMs;

      let r3Idx = -1;
      let r4Idx = -1;
      if (lat >= -36 && lat <= 38.5 && lng >= -26 && lng <= 64 && typeof window.h3 !== "undefined") {
        const h3r3 = window.h3.latLngToCell(lat, lng, 3);
        if (r3Map.has(h3r3)) r3Idx = r3Map.get(h3r3);
        const h3r4 = window.h3.latLngToCell(lat, lng, 4);
        if (r4Map.has(h3r4)) r4Idx = r4Map.get(h3r4);
      }

      parsed.push({
        id: f.id || ("q-" + i),
        lat,
        lng,
        depth,
        mag,
        magType: props.magType || "mb",
        place: props.place || "Unknown location",
        timeMs,
        timeUTC: formatUTC(timeMs),
        url: String(props.url).startsWith("https://earthquake.usgs.gov/") ? props.url : "https://earthquake.usgs.gov/earthquakes/map/",
        title: props.title || ("M " + mag.toFixed(1) + " — " + (props.place || "")),
        r3Idx,
        r4Idx
      });
    }

    // Sort chronologically for replay
    parsed.sort((a, b) => a.timeMs - b.timeMs);
    quakesData = parsed;
    state.quakeMinTimeMs = isFinite(minT) ? minT : Date.now() - 7 * 86400000;
    state.quakeMaxTimeMs = isFinite(maxT) ? maxT : Date.now();

    const countLbl = document.getElementById("quake-count-lbl");
    if (countLbl) countLbl.textContent = String(quakesData.length);
  }

  function recomputeCellHazardCounts() {
    r3FireCounts = new Int32Array(r3Cells.length);
    r3QuakeCounts = new Int32Array(r3Cells.length);
    r4FireCounts = new Int32Array(r4Cells.length);
    r4QuakeCounts = new Int32Array(r4Cells.length);

    for (let i = 0; i < firesData.length; i++) {
      const f = firesData[i];
      if (f.r3Idx >= 0) r3FireCounts[f.r3Idx]++;
      if (f.r4Idx >= 0) r4FireCounts[f.r4Idx]++;
    }
    for (let i = 0; i < quakesData.length; i++) {
      const q = quakesData[i];
      if (q.r3Idx >= 0) r3QuakeCounts[q.r3Idx]++;
      if (q.r4Idx >= 0) r4QuakeCounts[q.r4Idx]++;
    }
  }

  function formatUTC(ms) {
    try {
      const d = new Date(ms);
      return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
    } catch (e) {
      return "—";
    }
  }

  // --------------------------------------------------------------------------
  // 4. Three.js Globe Scene Construction
  // --------------------------------------------------------------------------
  function initThreeScene() {
    const container = document.getElementById("globe-container");
    const canvas = document.getElementById("globe-canvas");

    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setClearColor(0x050a12, 1);

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(
      38,
      container.clientWidth / Math.max(1, container.clientHeight),
      1,
      2000
    );
    updateCameraViewportOffset(container.clientWidth, container.clientHeight);

    // Subtle scientific ambient + directional lighting
    const ambient = new THREE.AmbientLight(0xdbeafe, 0.85);
    scene.add(ambient);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.35);
    dirLight.position.set(220, 180, 160);
    scene.add(dirLight);

    // Build all layers
    buildEarthBaseSphere();
    buildAtmosphereHalo();
    buildSolarTerminator();
    buildCountryBorders();
    buildWealthHexLayer();
    buildFiresLayer();
    buildQuakesLayer();
    buildHighlightHexRing();

    updateCameraPositionImmediate();
  }

  function getDefaultAfricaDist(w) {
    const width = w || window.innerWidth || 1440;
    // Fit Africa between the panels even on narrow or tall screens.
    const height = document.getElementById('globe-container').clientHeight;
    const available = width <= 1080 ? Math.min(width-20, height-275) : Math.min(width-775,height-175);
    return clamp(78 + 184 * height / Math.max(available,130), 295, 840);
  }

  function updateCameraViewportOffset(w, h) {
    if (!camera) return;
    camera.aspect = w / Math.max(1, h);
    if (!state.userZoomed) {
      state.targetDist = getDefaultAfricaDist(w);
      state.camDist = state.targetDist;
    }
    if (w <= 1080) {
      // On mobile (e.g. 390x844), shift optical center upward so Africa sits clearly
      // in the open window between the top bar/strip and the bottom exposure dock
      const offsetY = 16;
      camera.setViewOffset(w, h, 0, offsetY, w, h);
    } else {
      // On desktop (e.g. 1440x900), center between left (310px) and right (350px) panels
      const offsetX = 18;
      const offsetY = 12;
      camera.setViewOffset(w, h, offsetX, offsetY, w, h);
    }
    camera.updateProjectionMatrix();
  }

  // Procedural 2048x1024 scientific Earth base texture using COUNTRIES_110M
  function buildEarthBaseSphere() {
    const texCanvas = document.createElement("canvas");
    texCanvas.width = 2048;
    texCanvas.height = 1024;
    const ctx = texCanvas.getContext("2d");

    // Abyssal bathymetry ocean gradient
    const grad = ctx.createLinearGradient(0, 0, 0, texCanvas.height);
    grad.addColorStop(0.0, "#050b14");
    grad.addColorStop(0.25, "#07111f");
    grad.addColorStop(0.5, "#091728");
    grad.addColorStop(0.75, "#07111f");
    grad.addColorStop(1.0, "#050b14");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, texCanvas.width, texCanvas.height);

    // Subtle scientific graticule (15 deg grid)
    ctx.strokeStyle = "rgba(86, 144, 198, 0.09)";
    ctx.lineWidth = 1;
    for (let lng = -180; lng <= 180; lng += 15) {
      const x = ((lng + 180) / 360) * texCanvas.width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, texCanvas.height);
      ctx.stroke();
    }
    for (let lat = -75; lat <= 75; lat += 15) {
      const y = ((90 - lat) / 180) * texCanvas.height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(texCanvas.width, y);
      ctx.stroke();
    }

    // Equator & Prime Meridian slightly brighter
    ctx.strokeStyle = "rgba(105, 175, 235, 0.18)";
    ctx.beginPath();
    ctx.moveTo(0, texCanvas.height / 2);
    ctx.lineTo(texCanvas.width, texCanvas.height / 2);
    ctx.moveTo(texCanvas.width / 2, 0);
    ctx.lineTo(texCanvas.width / 2, texCanvas.height);
    ctx.stroke();

    // Rasterize landmasses from COUNTRIES_110M
    for (let i = 0; i < countriesFeatures.length; i++) {
      const f = countriesFeatures[i];
      const g = f.geometry;
      if (!g) continue;
      const isAfrica = f.properties && f.properties.continent === "Africa";
      ctx.fillStyle = isAfrica ? "#122133" : "#0e1928";
      ctx.strokeStyle = isAfrica ? "rgba(80, 145, 200, 0.28)" : "rgba(65, 110, 155, 0.18)";
      ctx.lineWidth = 1.2;

      const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      for (let p = 0; p < polys.length; p++) {
        const ring = polys[p][0];
        if (!ring || ring.length < 3) continue;
        ctx.beginPath();
        for (let k = 0; k < ring.length; k++) {
          const x = ((ring[k][0] + 180) / 360) * texCanvas.width;
          const y = ((90 - ring[k][1]) / 180) * texCanvas.height;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    const texture = new THREE.CanvasTexture(texCanvas);
    texture.needsUpdate = true;

    const geom = new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64);
    const mat = new THREE.MeshBasicMaterial({ map: texture });
    earthMesh = new THREE.Mesh(geom, mat);
    scene.add(earthMesh);
  }

  // Atmospheric limb Fresnel halo
  function buildAtmosphereHalo() {
    const geom = new THREE.SphereGeometry(GLOBE_RADIUS * 1.032, 64, 48);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {},
      vertexShader: [
        "varying vec3 vNormal;",
        "varying vec3 vViewDir;",
        "void main() {",
        "  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);",
        "  vNormal = normalize(normalMatrix * normal);",
        "  vViewDir = normalize(-mvPos.xyz);",
        "  gl_Position = projectionMatrix * mvPos;",
        "}"
      ].join("\n"),
      fragmentShader: [
        "varying vec3 vNormal;",
        "varying vec3 vViewDir;",
        "void main() {",
        "  float rim = pow(clamp(0.62 - dot(vNormal, vViewDir), 0.0, 1.0), 2.6);",
        "  gl_FragColor = vec4(0.18, 0.52, 0.82, rim * 0.34);",
        "}"
      ].join("\n")
    });
    atmosphereMesh = new THREE.Mesh(geom, mat);
    scene.add(atmosphereMesh);
  }

  // Day-Night Solar Terminator for retrieval timestamp 2026-11-02 21:01 UTC
  function buildSolarTerminator() {
    terminatorGroup = new THREE.Group();

    // At 2026-11-02 21:01 UTC:
    // Subsolar longitude = -(21.0167 - 12.0) * 15 = -135.25 deg
    // Subsolar latitude (Nov 2 solar declination) = -14.85 deg
    const sunVec = latLngToVec3(-14.85, -135.25, 1).normalize();

    // Build great-circle terminator line orthogonal to sunVec
    const upRef = new THREE.Vector3(0, 1, 0);
    const uAxis = new THREE.Vector3().crossVectors(sunVec, upRef).normalize();
    const vAxis = new THREE.Vector3().crossVectors(sunVec, uAxis).normalize();

    const segments = 180;
    const linePts = [];
    const rTerm = GLOBE_RADIUS + 0.14;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      linePts.push(
        new THREE.Vector3(
          (uAxis.x * cosA + vAxis.x * sinA) * rTerm,
          (uAxis.y * cosA + vAxis.y * sinA) * rTerm,
          (uAxis.z * cosA + vAxis.z * sinA) * rTerm
        )
      );
    }

    const lineGeom = new THREE.BufferGeometry().setFromPoints(linePts);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35
    });
    const termLine = new THREE.Line(lineGeom, lineMat);
    terminatorGroup.add(termLine);

    // Subtle day/night hemisphere shading shell
    const shellGeom = new THREE.SphereGeometry(GLOBE_RADIUS + 0.05, 64, 48);
    const shellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: sunVec }
      },
      vertexShader: [
        "varying vec3 vWorldNormal;",
        "void main() {",
        "  vWorldNormal = normalize(position);",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "}"
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 uSunDir;",
        "varying vec3 vWorldNormal;",
        "void main() {",
        "  float d = dot(vWorldNormal, uSunDir);",
        "  float nightMask = smoothstep(0.08, -0.12, d);",
        "  gl_FragColor = vec4(0.01, 0.03, 0.07, nightMask * 0.22);",
        "}"
      ].join("\n")
    });
    const shellMesh = new THREE.Mesh(shellGeom, shellMat);
    terminatorGroup.add(shellMesh);

    terminatorGroup.visible = state.showTerminator;
    scene.add(terminatorGroup);
  }

  // Country Outlines (COUNTRIES_110M)
  function buildCountryBorders() {
    const positions = [];
    const rBorder = GLOBE_RADIUS + 0.16;

    function addRingSegments(ring) {
      for (let i = 0; i < ring.length - 1; i++) {
        const lng0 = ring[i][0], lat0 = ring[i][1];
        const lng1 = ring[i + 1][0], lat1 = ring[i + 1][1];
        if (Math.abs(lng1 - lng0) > 90) continue; // skip antimeridian wrap
        const dist = Math.hypot(lng1 - lng0, lat1 - lat0);
        const steps = Math.max(1, Math.ceil(dist / 2.2));
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const v0 = latLngToVec3(lerp(lat0, lat1, t0), lerp(lng0, lng1, t0), rBorder);
          const v1 = latLngToVec3(lerp(lat0, lat1, t1), lerp(lng0, lng1, t1), rBorder);
          positions.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z);
        }
      }
    }

    for (let i = 0; i < countriesFeatures.length; i++) {
      const g = countriesFeatures[i].geometry;
      if (!g) continue;
      if (g.type === "Polygon") {
        for (let r = 0; r < g.coordinates.length; r++) {
          addRingSegments(g.coordinates[r]);
        }
      } else if (g.type === "MultiPolygon") {
        for (let p = 0; p < g.coordinates.length; p++) {
          for (let r = 0; r < g.coordinates[p].length; r++) {
            addRingSegments(g.coordinates[p][r]);
          }
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x4b6a8b,
      transparent: true,
      opacity: 0.55
    });
    bordersLine = new THREE.LineSegments(geom, mat);
    bordersLine.visible = state.showBorders;
    scene.add(bordersLine);
  }

  // --------------------------------------------------------------------------
  // 5. Wealth H3 Hexagons Layer (R3 & R4, Colour + 3D Poverty Extrusion)
  // --------------------------------------------------------------------------
  function getActiveCells() {
    return state.h3Res === 4 ? r4Cells : r3Cells;
  }

  function ensureCellBoundary(cell) {
    if (cell.boundary) return cell.boundary;
    if (typeof window.h3 !== "undefined" && typeof window.h3.cellToBoundary === "function") {
      cell.boundary = window.h3.cellToBoundary(cell.h3);
      return cell.boundary;
    }
    // Fallback approximate hexagon around centroid if h3-js unavailable
    const d = 0.22;
    cell.boundary = [
      [cell.lat + d, cell.lng],
      [cell.lat + d * 0.5, cell.lng + d * 0.86],
      [cell.lat - d * 0.5, cell.lng + d * 0.86],
      [cell.lat - d, cell.lng],
      [cell.lat - d * 0.5, cell.lng - d * 0.86],
      [cell.lat + d * 0.5, cell.lng - d * 0.86]
    ];
    return cell.boundary;
  }

  function buildWealthHexLayer() {
    if (hexMesh) {
      scene.remove(hexMesh);
      hexMesh.geometry.dispose();
      hexMesh = null;
    }
    if (hexWireMesh) {
      scene.remove(hexWireMesh);
      hexWireMesh.geometry.dispose();
      hexWireMesh = null;
    }

    const cells = getActiveCells();
    const inset = state.h3Res === 4 ? 0.92 : 0.91;

    // Count vertices needed
    let totalTriVerts = 0;
    let totalWireVerts = 0;
    for (let i = 0; i < cells.length; i++) {
      const b = ensureCellBoundary(cells[i]);
      const k = b.length;
      // Top cap: k triangles (3*k verts), Side walls: 2*k triangles (6*k verts)
      totalTriVerts += 9 * k;
      totalWireVerts += 2 * k;
    }

    const positions = new Float32Array(totalTriVerts * 3);
    const colors = new Float32Array(totalTriVerts * 3);
    const wirePositions = new Float32Array(totalWireVerts * 3);

    // Precompute inset boundary lat/lng per cell for ultra-fast timeline updates
    const cellMeta = new Array(cells.length);
    const triToCellIdx = new Int32Array(totalTriVerts / 3);

    let vOffset = 0;
    let wOffset = 0;
    let triIdx = 0;

    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const b = c.boundary;
      const k = b.length;
      const ringLat = new Float32Array(k);
      const ringLng = new Float32Array(k);

      for (let j = 0; j < k; j++) {
        ringLat[j] = lerp(c.lat, b[j][0], inset);
        ringLng[j] = lerp(c.lng, b[j][1], inset);
      }

      cellMeta[i] = {
        vStart: vOffset,
        wStart: wOffset,
        k: k,
        cLat: c.lat,
        cLng: c.lng,
        ringLat,
        ringLng
      };

      const totalCellTris = 3 * k;
      for (let t = 0; t < totalCellTris; t++) {
        triToCellIdx[triIdx++] = i;
      }

      vOffset += 9 * k * 3;
      wOffset += 2 * k * 3;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.FrontSide
    });
    hexMesh = new THREE.Mesh(geom, mat);
    hexMesh.visible = state.showWealth;
    scene.add(hexMesh);

    const wireGeom = new THREE.BufferGeometry();
    wireGeom.setAttribute("position", new THREE.BufferAttribute(wirePositions, 3));
    const wireMat = new THREE.LineBasicMaterial({
      color: 0x050d18,
      transparent: true,
      opacity: state.h3Res === 4 ? 0.35 : 0.65
    });
    hexWireMesh = new THREE.LineSegments(wireGeom, wireMat);
    hexWireMesh.visible = state.showWealth;
    scene.add(hexWireMesh);

    hexGeometryMeta = {
      cells,
      cellMeta,
      triToCellIdx,
      positions,
      colors,
      wirePositions
    };

    updateWealthHexAttributes();
  }

  function updateWealthHexAttributes() {
    if (!hexGeometryMeta || !hexMesh) return;
    const { cells, cellMeta, positions, colors, wirePositions } = hexGeometryMeta;
    const pIdx = state.periodIdx;
    const mode = state.wealthMode;
    const rBase = GLOBE_RADIUS + 0.08;

    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const meta = cellMeta[i];
      const k = meta.k;
      const rTop = getCellTopRadius(c, pIdx);
      const rWire = rTop + 0.02;
      const rgb = getWealthColorRGB(c, pIdx, mode);
      const sideR = rgb[0] * 0.62;
      const sideG = rgb[1] * 0.62;
      const sideB = rgb[2] * 0.62;

      let vo = meta.vStart;
      let wo = meta.wStart;

      // Center vertex on top cap
      const cPhi = (90 - meta.cLat) * DEG2RAD;
      const cTheta = (meta.cLng + 180) * DEG2RAD;
      const cSinPhi = Math.sin(cPhi);
      const cx = -rTop * Math.cos(cTheta) * cSinPhi;
      const cy =  rTop * Math.cos(cPhi);
      const cz =  rTop * Math.sin(cTheta) * cSinPhi;

      for (let j = 0; j < k; j++) {
        const jNext = (j + 1) % k;
        const lat0 = meta.ringLat[j], lng0 = meta.ringLng[j];
        const lat1 = meta.ringLat[jNext], lng1 = meta.ringLng[jNext];

        // Top triangle: Center -> V0 -> V1 (CCW outward on sphere)
        positions[vo]     = cx;
        positions[vo + 1] = cy;
        positions[vo + 2] = cz;
        latLngToXYZ(lat0, lng0, rTop, positions, vo + 3);
        latLngToXYZ(lat1, lng1, rTop, positions, vo + 6);

        colors[vo]     = rgb[0]; colors[vo + 1] = rgb[1]; colors[vo + 2] = rgb[2];
        colors[vo + 3] = rgb[0]; colors[vo + 4] = rgb[1]; colors[vo + 5] = rgb[2];
        colors[vo + 6] = rgb[0]; colors[vo + 7] = rgb[1]; colors[vo + 8] = rgb[2];
        vo += 9;

        // Side wall quad (2 triangles): Top0 -> Base0 -> Base1, and Top0 -> Base1 -> Top1
        const t0x = positions[vo - 6], t0y = positions[vo - 5], t0z = positions[vo - 4];
        const t1x = positions[vo - 3], t1y = positions[vo - 2], t1z = positions[vo - 1];

        const b0Scale = rBase / rTop;
        const b0x = t0x * b0Scale, b0y = t0y * b0Scale, b0z = t0z * b0Scale;
        const b1x = t1x * b0Scale, b1y = t1y * b0Scale, b1z = t1z * b0Scale;

        // Tri 1
        positions[vo]     = t0x; positions[vo + 1] = t0y; positions[vo + 2] = t0z;
        positions[vo + 3] = b0x; positions[vo + 4] = b0y; positions[vo + 5] = b0z;
        positions[vo + 6] = b1x; positions[vo + 7] = b1y; positions[vo + 8] = b1z;
        // Tri 2
        positions[vo + 9]  = t0x; positions[vo + 10] = t0y; positions[vo + 11] = t0z;
        positions[vo + 12] = b1x; positions[vo + 13] = b1y; positions[vo + 14] = b1z;
        positions[vo + 15] = t1x; positions[vo + 16] = t1y; positions[vo + 17] = t1z;

        for (let sc = 0; sc < 18; sc += 3) {
          colors[vo + sc]     = sideR;
          colors[vo + sc + 1] = sideG;
          colors[vo + sc + 2] = sideB;
        }
        vo += 18;

        // Wireframe top outline segment
        const wScale = rWire / rTop;
        wirePositions[wo]     = t0x * wScale;
        wirePositions[wo + 1] = t0y * wScale;
        wirePositions[wo + 2] = t0z * wScale;
        wirePositions[wo + 3] = t1x * wScale;
        wirePositions[wo + 4] = t1y * wScale;
        wirePositions[wo + 5] = t1z * wScale;
        wo += 6;
      }
    }

    hexMesh.geometry.attributes.position.needsUpdate = true;
    hexMesh.geometry.attributes.color.needsUpdate = true;
    hexMesh.geometry.computeBoundingSphere();

    hexWireMesh.geometry.attributes.position.needsUpdate = true;
    hexWireMesh.geometry.computeBoundingSphere();

    // Also keep fires and quakes elevated above the updated hexagon heights
    updateFiresElevation();
    updateQuakesElevation();
    updateHighlightHexRing();
  }

  function buildHighlightHexRing() {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(12 * 3), 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      linewidth: 2
    });
    highlightHexLine = new THREE.LineLoop(geom, mat);
    highlightHexLine.visible = false;
    scene.add(highlightHexLine);
  }

  function updateHighlightHexRing() {
    if (!highlightHexLine) return;
    const active = state.hoveredItem || state.pinnedItem;
    const cell = active && active.cell;
    if (!cell || !state.showWealth) {
      highlightHexLine.visible = false;
      return;
    }
    const b = ensureCellBoundary(cell);
    const rHigh = getCellTopRadius(cell, state.periodIdx) + 0.16;
    const pts = [];
    for (let i = 0; i < b.length; i++) {
      pts.push(latLngToVec3(b[i][0], b[i][1], rHigh));
    }
    highlightHexLine.geometry.dispose();
    highlightHexLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    highlightHexLine.visible = true;
  }

  // --------------------------------------------------------------------------
  // 6. 24-Hour Active Fires Layer (14,612 detections, FRP size/glow, Day/Night)
  // --------------------------------------------------------------------------
  function buildFiresLayer() {
    if (firesPoints) {
      scene.remove(firesPoints);
      firesPoints.geometry.dispose();
      firesPoints = null;
    }

    const n = firesData.length;
    const positions = new Float32Array(n * 3);
    const aFrp = new Float32Array(n);
    const aIsNight = new Float32Array(n);
    const aVisible = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const f = firesData[i];
      aFrp[i] = f.frp;
      aIsNight[i] = f.daynight === "N" ? 1.0 : 0.0;
      aVisible[i] = 1.0;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("aFrp", new THREE.BufferAttribute(aFrp, 1));
    geom.setAttribute("aIsNight", new THREE.BufferAttribute(aIsNight, 1));
    geom.setAttribute("aVisible", new THREE.BufferAttribute(aVisible, 1));

    firesMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uTime: { value: 0 }
      },
      vertexShader: [
        "attribute float aFrp;",
        "attribute float aIsNight;",
        "attribute float aVisible;",
        "uniform float uPixelRatio;",
        "varying float vIsNight;",
        "varying float vIntensity;",
        "varying float vVisible;",
        "void main() {",
        "  vIsNight = aIsNight;",
        "  vVisible = aVisible;",
        "  vec3 worldPos = position;",
        "  vec3 toCam = normalize(cameraPosition - worldPos);",
        "  float facing = dot(normalize(worldPos), toCam);",
        "  if (aVisible < 0.5 || facing < -0.02) {",
        "    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
        "    gl_PointSize = 0.0;",
        "    return;",
        "  }",
        "  vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);",
        "  float dist = max(60.0, -mvPos.z);",
        "  float frpNorm = clamp(log2(max(1.0, aFrp) + 1.5) / 8.5, 0.15, 1.0);",
        "  vIntensity = frpNorm;",
        "  float baseSize = mix(4.2, 14.5, frpNorm) * (220.0 / dist);",
        "  gl_PointSize = clamp(baseSize * uPixelRatio, 3.0, 28.0);",
        "  gl_Position = projectionMatrix * mvPos;",
        "}"
      ].join("\n"),
      fragmentShader: [
        "varying float vIsNight;",
        "varying float vIntensity;",
        "varying float vVisible;",
        "void main() {",
        "  if (vVisible < 0.5) discard;",
        "  vec2 uv = gl_PointCoord * 2.0 - 1.0;",
        "  float r = length(uv);",
        "  if (r > 1.0) discard;",
        "  if (vIsNight < 0.5) {",
        "    // Day detection (D): Solar Gold-Yellow core with warm amber glow",
        "    float core = smoothstep(0.55, 0.0, r);",
        "    float halo = pow(1.0 - r, 1.85);",
        "    vec3 col = mix(vec3(1.0, 0.48, 0.02), vec3(1.0, 0.92, 0.45), core);",
        "    float alpha = clamp(halo * (0.68 + 0.32 * vIntensity), 0.0, 0.96);",
        "    gl_FragColor = vec4(col, alpha);",
        "  } else {",
        "    // Night detection (N): Deep Ember-Orange core + distinct outer ring",
        "    float core = smoothstep(0.42, 0.0, r);",
        "    float ring = smoothstep(0.16, 0.0, abs(r - 0.72));",
        "    float halo = pow(1.0 - r, 2.2) * 0.65;",
        "    vec3 col = mix(vec3(1.0, 0.25, 0.06), vec3(1.0, 0.78, 0.42), max(core, ring * 0.85));",
        "    float alpha = clamp(max(core * 0.95, max(ring * 0.88, halo)), 0.0, 0.96);",
        "    gl_FragColor = vec4(col, alpha);",
        "  }",
        "}"
      ].join("\n")
    });

    firesPoints = new THREE.Points(geom, firesMaterial);
    firesPoints.visible = state.showFires;
    scene.add(firesPoints);

    updateFiresElevation();
  }

  function updateFiresElevation() {
    if (!firesPoints) return;
    const posAttr = firesPoints.geometry.attributes.position;
    const posArr = posAttr.array;
    const pIdx = state.periodIdx;
    const useR4 = state.h3Res === 4;

    for (let i = 0; i < firesData.length; i++) {
      const f = firesData[i];
      let r = GLOBE_RADIUS + 0.32;
      if (state.showWealth) {
        const cIdx = useR4 ? f.r4Idx : f.r3Idx;
        if (cIdx >= 0) {
          const cell = useR4 ? r4Cells[cIdx] : r3Cells[cIdx];
          if (cell) {
            r = Math.max(r, getCellTopRadius(cell, pIdx) + 0.16);
          }
        }
      }
      latLngToXYZ(f.lat, f.lng, r, posArr, i * 3);
    }
    posAttr.needsUpdate = true;
    firesPoints.geometry.computeBoundingSphere();
  }

  function updateFiresFilter() {
    if (!firesPoints) return;
    const visAttr = firesPoints.geometry.attributes.aVisible;
    const visArr = visAttr.array;
    const filter = state.fireFilter;
    for (let i = 0; i < firesData.length; i++) {
      visArr[i] = (filter === "all" || firesData[i].daynight === filter) ? 1.0 : 0.0;
    }
    visAttr.needsUpdate = true;
  }

  // --------------------------------------------------------------------------
  // 7. 7-Day USGS Earthquakes Layer (Animated Curved Shockwave Rings)
  // --------------------------------------------------------------------------
  const QUAKE_GRID_N = 4; // 4x4 curved spherical patch per earthquake (16 quads = 32 tris)

  function buildQuakesLayer() {
    if (quakesMesh) {
      scene.remove(quakesMesh);
      quakesMesh.geometry.dispose();
      quakesMesh = null;
    }

    const n = quakesData.length;
    const vertsPerQuake = (QUAKE_GRID_N + 1) * (QUAKE_GRID_N + 1);
    const trisPerQuake = QUAKE_GRID_N * QUAKE_GRID_N * 2;

    const positions = new Float32Array(n * vertsPerQuake * 3);
    const uvs = new Float32Array(n * vertsPerQuake * 2);
    const colors = new Float32Array(n * vertsPerQuake * 3);
    const aSpeed = new Float32Array(n * vertsPerQuake);
    const aPhase = new Float32Array(n * vertsPerQuake);
    const aReplayState = new Float32Array(n * vertsPerQuake);
    const indices = new Uint32Array(n * trisPerQuake * 3);

    let idxOffset = 0;
    for (let i = 0; i < n; i++) {
      const q = quakesData[i];
      const rgb = getQuakeDepthColorRGB(q.depth);
      const speed = 0.42 + Math.max(0, q.mag - 2.0) * 0.24;
      const phase = (i * 0.41) % 1.0;
      const vBase = i * vertsPerQuake;

      let vLocal = 0;
      for (let gy = 0; gy <= QUAKE_GRID_N; gy++) {
        const v = (gy / QUAKE_GRID_N) * 2 - 1;
        for (let gx = 0; gx <= QUAKE_GRID_N; gx++) {
          const u = (gx / QUAKE_GRID_N) * 2 - 1;
          const vi = vBase + vLocal;
          uvs[vi * 2]     = u;
          uvs[vi * 2 + 1] = v;
          colors[vi * 3]     = rgb[0];
          colors[vi * 3 + 1] = rgb[1];
          colors[vi * 3 + 2] = rgb[2];
          aSpeed[vi] = speed;
          aPhase[vi] = phase;
          aReplayState[vi] = 1.0;
          vLocal++;
        }
      }

      const stride = QUAKE_GRID_N + 1;
      for (let gy = 0; gy < QUAKE_GRID_N; gy++) {
        for (let gx = 0; gx < QUAKE_GRID_N; gx++) {
          const i00 = vBase + gy * stride + gx;
          const i10 = i00 + 1;
          const i01 = i00 + stride;
          const i11 = i01 + 1;
          indices[idxOffset++] = i00;
          indices[idxOffset++] = i10;
          indices[idxOffset++] = i11;
          indices[idxOffset++] = i00;
          indices[idxOffset++] = i11;
          indices[idxOffset++] = i01;
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geom.setAttribute("aSpeed", new THREE.BufferAttribute(aSpeed, 1));
    geom.setAttribute("aPhase", new THREE.BufferAttribute(aPhase, 1));
    geom.setAttribute("aReplayState", new THREE.BufferAttribute(aReplayState, 1));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));

    quakesMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      // Seed uTime at 14.0 so on Frame 0 (first screenshot!) all shockwave rings are mid-expansion
      uniforms: {
        uTime: { value: 14.0 }
      },
      vertexShader: [
        "attribute vec3 color;",
        "attribute float aSpeed;",
        "attribute float aPhase;",
        "attribute float aReplayState;",
        "varying vec2 vUv;",
        "varying vec3 vColor;",
        "varying float vSpeed;",
        "varying float vPhase;",
        "varying float vReplayState;",
        "void main() {",
        "  vUv = uv;",
        "  vColor = color;",
        "  vSpeed = aSpeed;",
        "  vPhase = aPhase;",
        "  vReplayState = aReplayState;",
        "  vec3 worldPos = position;",
        "  vec3 toCam = normalize(cameraPosition - worldPos);",
        "  if (dot(normalize(worldPos), toCam) < -0.08 || aReplayState < 0.05) {",
        "    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
        "    return;",
        "  }",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);",
        "}"
      ].join("\n"),
      fragmentShader: [
        "uniform float uTime;",
        "varying vec2 vUv;",
        "varying vec3 vColor;",
        "varying float vSpeed;",
        "varying float vPhase;",
        "varying float vReplayState;",
        "void main() {",
        "  float r = length(vUv);",
        "  if (r > 1.0 || vReplayState < 0.05) discard;",
        "  // Rings fade out sooner so they stay quiet and never cover surrounding hexagons",
        "  float outerFade = pow(1.0 - smoothstep(0.10, 0.82, r), 1.85);",
        "  // Expanding shockwave ring",
        "  float waveCoord = r * 1.55 - uTime * vSpeed + vPhase * 2.0;",
        "  float w = fract(waveCoord);",
        "  float ring = smoothstep(0.0, 0.075, w) * (1.0 - smoothstep(0.075, 0.25, w));",
        "  ring *= outerFade;",
        "  // Single thin rest-state ring & compact epicentre dot",
        "  float restRing = smoothstep(0.025, 0.0, abs(r - 0.24));",
        "  float core = smoothstep(0.068, 0.015, r);",
        "  // Extra burst halo when triggered during 30s week replay",
        "  float burstBoost = clamp(vReplayState - 1.0, 0.0, 1.5);",
        "  float burstRing = 0.0;",
        "  if (burstBoost > 0.01) {",
        "    float bRad = clamp(1.0 - burstBoost * 0.65, 0.08, 0.88);",
        "    burstRing = smoothstep(0.09, 0.0, abs(r - bRad)) * 0.95;",
        "  }",
        "  float alpha = clamp((ring * 0.48 + restRing * 0.42 + core * 0.78 + burstRing) * min(1.0, vReplayState), 0.0, 0.86);",
        "  if (alpha < 0.02) discard;",
        "  vec3 finalCol = mix(vColor, vec3(1.0, 1.0, 1.0), clamp(core * 0.55 + burstRing * 0.35, 0.0, 0.75));",
        "  gl_FragColor = vec4(finalCol, alpha);",
        "}"
      ].join("\n")
    });

    quakesMesh = new THREE.Mesh(geom, quakesMaterial);
    quakesMesh.visible = state.showQuakes;
    scene.add(quakesMesh);

    updateQuakesElevation();
  }

  function updateQuakesElevation() {
    if (!quakesMesh) return;
    const posAttr = quakesMesh.geometry.attributes.position;
    const posArr = posAttr.array;
    const vertsPerQuake = (QUAKE_GRID_N + 1) * (QUAKE_GRID_N + 1);
    const pIdx = state.periodIdx;
    const useR4 = state.h3Res === 4;

    const upRef = new THREE.Vector3(0, 1, 0);
    const fallbackRef = new THREE.Vector3(1, 0, 0);
    const tangentU = new THREE.Vector3();
    const tangentV = new THREE.Vector3();
    const pt = new THREE.Vector3();

    for (let i = 0; i < quakesData.length; i++) {
      const q = quakesData[i];
      let rQuake = GLOBE_RADIUS + 0.48;
      if (state.showWealth) {
        const cIdx = useR4 ? q.r4Idx : q.r3Idx;
        if (cIdx >= 0) {
          const cell = useR4 ? r4Cells[cIdx] : r3Cells[cIdx];
          if (cell) {
            rQuake = Math.max(rQuake, getCellTopRadius(cell, pIdx) + 0.30);
          }
        }
      }
      q.renderRadius = rQuake;

      // Shockwave patch radius on globe scales with earthquake magnitude:
      // On GLOBE_RADIUS=100, 1 deg is 1.745 units; a 3-degree maximum total diameter span is 1.5 deg radius (~2.62 units).
      const magNorm = clamp((q.mag - 2.5) / 3.2, 0, 1);
      const patchSize = 0.90 + magNorm * 1.72; // ~1.0 deg total span at M2.5 up to ~3.0 deg total span at M5.7+
      q.patchSize = patchSize;

      const center = latLngToVec3(q.lat, q.lng, 1).normalize();
      const ref = Math.abs(center.y) > 0.9 ? fallbackRef : upRef;
      tangentU.crossVectors(ref, center).normalize();
      tangentV.crossVectors(center, tangentU).normalize();

      const vBase = i * vertsPerQuake;
      let vLocal = 0;
      for (let gy = 0; gy <= QUAKE_GRID_N; gy++) {
        const v = ((gy / QUAKE_GRID_N) * 2 - 1) * patchSize;
        for (let gx = 0; gx <= QUAKE_GRID_N; gx++) {
          const u = ((gx / QUAKE_GRID_N) * 2 - 1) * patchSize;
          pt.set(
            center.x * GLOBE_RADIUS + tangentU.x * u + tangentV.x * v,
            center.y * GLOBE_RADIUS + tangentU.y * u + tangentV.y * v,
            center.z * GLOBE_RADIUS + tangentU.z * u + tangentV.z * v
          ).normalize().multiplyScalar(rQuake);

          const vi = (vBase + vLocal) * 3;
          posArr[vi]     = pt.x;
          posArr[vi + 1] = pt.y;
          posArr[vi + 2] = pt.z;
          vLocal++;
        }
      }
    }

    posAttr.needsUpdate = true;
    quakesMesh.geometry.computeBoundingSphere();
  }

  // --------------------------------------------------------------------------
  // 8. Exposure Panel Computation (Poorest Q1 vs Richest Q5 + All 5 Quintiles)
  // --------------------------------------------------------------------------
  function updateExposurePanel() {
    const pIdx = state.periodIdx;
    const useR4 = state.h3Res === 4;
    const cells = useR4 ? r4Cells : r3Cells;
    const fireCounts = useR4 ? r4FireCounts : r3FireCounts;
    const quakeCounts = useR4 ? r4QuakeCounts : r3QuakeCounts;

    // Sort cells by IWI for the selected period (tie-break deterministically by h3 id)
    const valid = [];
    for (let i = 0; i < cells.length; i++) {
      const val = cells[i].iwi[pIdx];
      if (val !== null && val !== undefined) {
        valid.push({ idx: i, val, h3: cells[i].h3 });
      }
    }
    valid.sort((a, b) => (a.val - b.val) || (a.h3 < b.h3 ? -1 : 1));

    const n = valid.length;
    const qFires = [0, 0, 0, 0, 0];
    const qQuakes = [0, 0, 0, 0, 0];
    const qMinVal = [Infinity, Infinity, Infinity, Infinity, Infinity];
    const qMaxVal = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity];

    for (let rank = 0; rank < n; rank++) {
      const q = Math.min(4, Math.floor((rank * 5) / n));
      const item = valid[rank];
      item.quintile = q + 1;
      cells[item.idx].currentQuintile = q + 1;
      qFires[q] += fireCounts[item.idx];
      qQuakes[q] += quakeCounts[item.idx];
      if (item.val < qMinVal[q]) qMinVal[q] = item.val;
      if (item.val > qMaxVal[q]) qMaxVal[q] = item.val;
    }

    const totalAfricanFires = qFires[0] + qFires[1] + qFires[2] + qFires[3] + qFires[4];
    const q1Pct = totalAfricanFires > 0 ? ((qFires[0] / totalAfricanFires) * 100).toFixed(1) : "0.0";
    const q5Pct = totalAfricanFires > 0 ? ((qFires[4] / totalAfricanFires) * 100).toFixed(1) : "0.0";

    // Update DOM plain numbers & shares
    const badge = document.getElementById("exposure-period-badge");
    if (badge) {
      const pShort = PERIODS[pIdx].slice(0, 4) + "–" + PERIODS[pIdx].slice(7, 9);
      badge.innerHTML = '<span class="num">' + pShort + '</span> · H3 R<span class="num">' + state.h3Res + '</span>';
    }

    const q1Range = document.getElementById("exp-q1-range");
    if (q1Range && isFinite(qMaxVal[0])) {
      q1Range.innerHTML = 'Bottom <span class="num">20%</span> · IWI ≤ <span class="num">' + qMaxVal[0].toFixed(1) + '</span>';
    }
    const q5Range = document.getElementById("exp-q5-range");
    if (q5Range && isFinite(qMinVal[4])) {
      q5Range.innerHTML = 'Top <span class="num">20%</span> · IWI ≥ <span class="num">' + qMinVal[4].toFixed(1) + '</span>';
    }

    const q1FiresEl = document.getElementById("exp-q1-fires");
    if (q1FiresEl) q1FiresEl.textContent = qFires[0].toLocaleString("en-US");

    const q1ShareEl = document.getElementById("exp-q1-share");
    if (q1ShareEl) {
      q1ShareEl.innerHTML = '<span class="num">' + q1Pct + '%</span> of fires in hexagons';
    }

    const q1QuakesEl = document.getElementById("exp-q1-quakes");
    if (q1QuakesEl) q1QuakesEl.textContent = qQuakes[0].toLocaleString("en-US");

    const q5FiresEl = document.getElementById("exp-q5-fires");
    if (q5FiresEl) q5FiresEl.textContent = qFires[4].toLocaleString("en-US");

    const q5ShareEl = document.getElementById("exp-q5-share");
    if (q5ShareEl) {
      q5ShareEl.innerHTML = '<span class="num">' + q5Pct + '%</span> of fires in hexagons';
    }

    const q5QuakesEl = document.getElementById("exp-q5-quakes");
    if (q5QuakesEl) q5QuakesEl.textContent = qQuakes[4].toLocaleString("en-US");

    const hexPerFifthEl = document.getElementById("exp-hex-per-fifth");
    if (hexPerFifthEl) {
      hexPerFifthEl.textContent = Math.round(n / 5).toLocaleString("en-US");
    }

    const totalAfricanQuakes = qQuakes[0] + qQuakes[1] + qQuakes[2] + qQuakes[3] + qQuakes[4];
    const totalEl = document.getElementById("exp-total-african-fires");
    if (totalEl) {
      totalEl.innerHTML = '<span class="num">' + totalAfricanFires.toLocaleString("en-US") + '</span>🔥 · <span class="num">' + totalAfricanQuakes + '</span>◎ in hexes';
    }

    // Render 5-quintile mini bars with share of fires in hexagons
    const barsEl = document.getElementById("exp-quintile-bars");
    if (barsEl) {
      const maxF = Math.max(1, ...qFires);
      const qLabels = ["Q1 Poor", "Q2", "Q3", "Q4", "Q5 Rich"];
      let html = "";
      for (let q = 0; q < 5; q++) {
        const pct = Math.max(6, Math.round((qFires[q] / maxF) * 100));
        const sharePct = totalAfricanFires > 0 ? Math.round((qFires[q] / totalAfricanFires) * 100) : 0;
        const qkTag = qQuakes[q] > 0 ? ' <span class="num" style="color:#38bdf8">' + qQuakes[q] + '◎</span>' : '';
        html +=
          '<div class="q-col" title="Quintile Q' + (q + 1) + ' (IWI ' + qMinVal[q].toFixed(1) + '–' + qMaxVal[q].toFixed(1) + '): ' + qFires[q].toLocaleString("en-US") + ' fires (' + sharePct + '% of fires in hexagons), ' + qQuakes[q] + ' quakes">' +
            '<div class="q-col-num"><span class="num">' + sharePct + '%</span>' + qkTag + '</div>' +
            '<div class="q-col-track"><div class="q-col-fill" style="height:' + pct + '%"></div></div>' +
            '<div class="q-col-lbl">' + qLabels[q] + '</div>' +
          '</div>';
      }
      barsEl.innerHTML = html;
    }

    updateHotspotsList();
  }

  // --------------------------------------------------------------------------
  // 9. Details on Hover or Tap + SVG 10-Period Sparkline
  // --------------------------------------------------------------------------
  function buildSparklineSVG(iwiArr, selectedIdx) {
    const w = 260;
    const h = 40;
    const padX = 28;
    const padY = 6;
    const innerW = w - padX * 2;
    const innerH = h - padY * 2;

    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < iwiArr.length; i++) {
      const v = iwiArr[i];
      if (v !== null && v !== undefined) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    if (!isFinite(minV)) { minV = 0; maxV = 100; }
    const span = Math.max(6, maxV - minV);
    const lo = Math.max(0, minV - span * 0.15);
    const hi = Math.min(100, maxV + span * 0.15);

    const pts = [];
    const coords = [];
    for (let i = 0; i < 10; i++) {
      const v = iwiArr[i];
      if (v === null || v === undefined) continue;
      const x = padX + (i / 9) * innerW;
      const y = padY + (1 - (v - lo) / Math.max(1e-5, hi - lo)) * innerH;
      pts.push(x.toFixed(1) + "," + y.toFixed(1));
      coords.push({ i, x, y, v });
    }

    const firstCoord = coords[0];
    const lastCoord = coords[coords.length - 1];

    let svg = '<svg class="sparkline-svg" viewBox="0 0 ' + w + ' ' + h + '" aria-label="10-period wealth sparkline from 1990 to 2019">';
    // Baseline grid
    svg += '<line x1="' + padX + '" y1="' + (h - padY) + '" x2="' + (w - padX) + '" y2="' + (h - padY) + '" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>';
    // Area fill under sparkline
    if (coords.length > 1) {
      const areaPts = firstCoord.x.toFixed(1) + "," + (h - padY) + " " + pts.join(" ") + " " + lastCoord.x.toFixed(1) + "," + (h - padY);
      svg += '<polygon points="' + areaPts + '" fill="rgba(56, 189, 248, 0.14)" />';
      svg += '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />';
    }
    // Dots for each period
    for (let k = 0; k < coords.length; k++) {
      const c = coords[k];
      const isSel = c.i === selectedIdx;
      svg += '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="' + (isSel ? 4.0 : 2.0) + '" fill="' + (isSel ? "#ffffff" : "#38bdf8") + '" stroke="' + (isSel ? "#0284c7" : "none") + '" stroke-width="1.5"/>';
    }
    // Start (1990) & End (2019) value labels (12px numeric monospace)
    if (firstCoord) {
      svg += '<text x="0" y="' + clamp(firstCoord.y + 4, 12, h - 2).toFixed(1) + '" fill="#94a3b8" font-size="12" font-family="monospace">' + firstCoord.v.toFixed(1) + '</text>';
    }
    if (lastCoord) {
      svg += '<text x="' + (w - 26) + '" y="' + clamp(lastCoord.y + 4, 12, h - 2).toFixed(1) + '" fill="#e0f2fe" font-size="12" font-family="monospace">' + lastCoord.v.toFixed(1) + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function renderDetailsHTML(item, isCompactTooltip) {
    if (!item) return "";
    const pIdx = state.periodIdx;
    const useR4 = state.h3Res === 4;
    const fireCounts = useR4 ? r4FireCounts : r3FireCounts;
    const quakeCounts = useR4 ? r4QuakeCounts : r3QuakeCounts;

    let html = "";

    // 1. If Earthquake hovered/selected
    if (item.quake) {
      const q = item.quake;
      const depthCol = getQuakeDepthHex(q.depth);
      html +=
        '<div class="detail-block detail-quake">' +
          '<div class="detail-top">' +
            '<span class="detail-type" style="color:' + depthCol + '">◎ Earthquake (USGS <span class="num">7</span>d)</span>' +
            '<span class="card-badge">M <span class="num">' + q.mag.toFixed(1) + '</span> ' + q.magType + '</span>' +
          '</div>' +
          '<div class="detail-title">' + escapeHTML(q.place) + '</div>' +
          '<div class="detail-kv-grid">' +
            '<div class="kv-item"><span class="kv-k">Magnitude</span><span class="kv-v">M <span class="num">' + q.mag.toFixed(2) + '</span></span></div>' +
            '<div class="kv-item"><span class="kv-k">Depth</span><span class="kv-v" style="color:' + depthCol + '"><span class="num">' + q.depth.toFixed(1) + '</span> km</span></div>' +
            '<div class="kv-item" style="grid-column: span 2;"><span class="kv-k">Time (UTC)</span><span class="kv-v"><span class="num">' + q.timeUTC.replace(" UTC", "") + '</span> UTC</span></div>' +
          '</div>' +
          (!isCompactTooltip
            ? '<a class="usgs-link" href="' + escapeHTML(q.url) + '" target="_blank" rel="noopener noreferrer">Open USGS Event Page ↗</a>'
            : '<div style="font-size:12px;color:#7dd3fc;margin-top:4px;">Click epicentre to pin &amp; open USGS page ↗</div>') +
        '</div>';
    }

    // 2. If Fire hovered/selected
    if (item.fire) {
      const f = item.fire;
      const dnText = f.daynight === "D" ? "Day (D)" : "Night (N)";
      html +=
        '<div class="detail-block detail-fire">' +
          '<div class="detail-top">' +
            '<span class="detail-type">🔥 Active Fire (MODIS <span class="num">24</span>h)</span>' +
            '<span class="card-badge">' + dnText + ' · ' + f.satellite + '</span>' +
          '</div>' +
          '<div class="detail-kv-grid">' +
            '<div class="kv-item"><span class="kv-k">FRP</span><span class="kv-v" style="color:#f5b82e"><span class="num">' + f.frp.toFixed(1) + '</span> MW</span></div>' +
            '<div class="kv-item"><span class="kv-k">Confidence</span><span class="kv-v num">' + f.confidence + '%</span></div>' +
            '<div class="kv-item"><span class="kv-k">Time (UTC)</span><span class="kv-v"><span class="num">' + f.acqDate + ' ' + f.acqTime.replace(" UTC", "") + '</span> UTC</span></div>' +
            '<div class="kv-item"><span class="kv-k">Day/Night</span><span class="kv-v">' + dnText + '</span></div>' +
          '</div>' +
        '</div>';
    }

    // 3. If Hexagon hovered/selected (or underlying the fire/quake!)
    if (item.cell) {
      const c = item.cell;
      const iwiNow = c.iwi[pIdx];
      const iwi1990 = c.iwi[0];
      const diff = (iwiNow !== null && iwi1990 !== null) ? (iwiNow - iwi1990) : 0;
      const diffStr = (diff >= 0 ? "+" : "") + diff.toFixed(1);
      const diffCol = diff > 2.2 ? "#34b38a" : diff < -1.8 ? "#c2643b" : "#94a3b8";
      const fCount = fireCounts ? fireCounts[c.idx] : 0;
      const qCount = quakeCounts ? quakeCounts[c.idx] : 0;
      const qBadge = c.currentQuintile ? ("Q" + c.currentQuintile + (c.currentQuintile === 1 ? " Poorest" : c.currentQuintile === 5 ? " Richest" : "")) : "";

      const shortPeriod = PERIODS[pIdx].slice(2, 4) + "–" + PERIODS[pIdx].slice(7, 9);
      html +=
        '<div class="detail-block detail-hex">' +
          '<div class="detail-top">' +
            '<span class="detail-type">⬡ Wealth Hex (' + escapeHTML(c.country || "Africa") + ')</span>' +
            '<span class="card-badge">' + qBadge + ' · <span class="num">' + c.h3.slice(0, 7) + '</span>…</span>' +
          '</div>' +
          '<div class="detail-kv-grid">' +
            '<div class="kv-item"><span class="kv-k">IWI (<span class="num">' + shortPeriod + '</span>)</span><span class="kv-v" style="color:#7dd3fc"><span class="num">' + (iwiNow !== null ? iwiNow.toFixed(1) : "—") + '</span> / <span class="num">100</span></span></div>' +
            '<div class="kv-item"><span class="kv-k">Δ vs <span class="num">90–92</span></span><span class="kv-v num" style="color:' + diffCol + '">' + diffStr + '</span></div>' +
            '<div class="kv-item"><span class="kv-k">Pixels (n)</span><span class="kv-v"><span class="num">' + c.n.toLocaleString("en-US") + '</span> px</span></div>' +
            '<div class="kv-item"><span class="kv-k">Hazards</span><span class="kv-v"><span class="num">' + fCount + '</span>🔥 · <span class="num">' + qCount + '</span>◎</span></div>' +
          '</div>' +
          '<div class="sparkline-box">' +
            '<div class="sparkline-header">' +
              '<span><span class="num">10</span>-period IWI (<span class="num">1990–92</span> → <span class="num">2017–19</span>)</span>' +
              '<span>Poverty: <span class="num">' + (iwiNow !== null ? (100 - iwiNow).toFixed(1) : "—") + '</span></span>' +
            '</div>' +
            buildSparklineSVG(c.iwi, pIdx) +
          '</div>' +
        '</div>';
    }

    return html;
  }

  function updateInspectorPanel() {
    const bodyEl = document.getElementById("inspector-body");
    const statusEl = document.getElementById("inspector-status");
    if (!bodyEl) return;

    const active = state.hoveredItem || state.pinnedItem;
    if (!active) {
      // Default featured card: show the Ethiopian Rift earthquake + its underlying poor hexagon so the panel is immediately informative on load!
      const ethiopiaQuake = quakesData.find(q => q.r3Idx >= 0) || quakesData[0];
      const cells = getActiveCells();
      const defaultCell = ethiopiaQuake
        ? (state.h3Res === 4 && ethiopiaQuake.r4Idx >= 0 ? r4Cells[ethiopiaQuake.r4Idx] : r3Cells[ethiopiaQuake.r3Idx])
        : cells[0];
      if (statusEl) statusEl.textContent = "Featured · Hover/Tap";
      bodyEl.innerHTML = renderDetailsHTML({ quake: ethiopiaQuake, cell: defaultCell }, false);
      return;
    }

    if (statusEl) {
      statusEl.textContent = state.pinnedItem && !state.hoveredItem ? "Pinned · Tap empty to unpin" : "Live Cursor Readout";
    }
    bodyEl.innerHTML = renderDetailsHTML(active, false);
  }

  function escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // --------------------------------------------------------------------------
  // 10. Most Exposed Hexagons & Earthquakes Search / Quick-Jump List
  // --------------------------------------------------------------------------
  function updateHotspotsList() {
    const listEl = document.getElementById("hotspot-list");
    if (!listEl) return;

    const pIdx = state.periodIdx;
    const useR4 = state.h3Res === 4;
    const cells = useR4 ? r4Cells : r3Cells;
    const fireCounts = useR4 ? r4FireCounts : r3FireCounts;
    const quakeCounts = useR4 ? r4QuakeCounts : r3QuakeCounts;
    const q = state.searchQuery.trim().toLowerCase();

    if (state.listMode === "quakes") {
      // List earthquakes (prioritizing Africa & nearby regions first, then highest magnitude)
      const filteredQuakes = quakesData.filter(qk => {
        if (!q) return true;
        return qk.place.toLowerCase().includes(q) || qk.title.toLowerCase().includes(q);
      }).slice().sort((a, b) => {
        const aInHex = a.r3Idx >= 0 ? 1 : 0;
        const bInHex = b.r3Idx >= 0 ? 1 : 0;
        if (aInHex !== bInHex) return bInHex - aInHex;
        const aNearAf = (a.lat >= -38 && a.lat <= 40 && a.lng >= -28 && a.lng <= 65) ? 1 : 0;
        const bNearAf = (b.lat >= -38 && b.lat <= 40 && b.lng >= -28 && b.lng <= 65) ? 1 : 0;
        if (aNearAf !== bNearAf) return bNearAf - aNearAf;
        return b.mag - a.mag;
      }).slice(0, 20);

      let html = "";
      for (let i = 0; i < filteredQuakes.length; i++) {
        const qk = filteredQuakes[i];
        const col = getQuakeDepthHex(qk.depth);
        html +=
          '<div class="hotspot-item" data-quake-idx="' + i + '" data-quake-id="' + escapeHTML(qk.id) + '">' +
            '<span class="hotspot-name" title="' + escapeHTML(qk.place) + '">◎ ' + escapeHTML(qk.place) + '</span>' +
            '<span class="hotspot-meta">' +
              '<span style="color:' + col + '">M<span class="num">' + qk.mag.toFixed(1) + '</span></span>' +
              '<span style="color:#94a3b8"><span class="num">' + Math.round(qk.depth) + '</span>km</span>' +
            '</span>' +
          '</div>';
      }
      listEl.innerHTML = html || '<div class="inspector-empty">No matching earthquakes.</div>';

      const items = listEl.querySelectorAll(".hotspot-item");
      items.forEach(el => {
        el.addEventListener("click", () => {
          const qId = el.getAttribute("data-quake-id");
          const qk = quakesData.find(x => String(x.id) === String(qId));
          if (!qk) return;
          const cellIdx = useR4 ? qk.r4Idx : qk.r3Idx;
          const cell = cellIdx >= 0 ? cells[cellIdx] : null;
          state.pinnedItem = { quake: qk, cell };
          state.hoveredItem = null;
          flyTo(qk.lat, qk.lng, 185);
          updateInspectorPanel();
          updateHighlightHexRing();
        });
      });
      return;
    }

    // Mode: Poorest hexagons with highest hazard exposure
    const candidates = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const fCnt = fireCounts[i];
      const qCnt = quakeCounts[i];
      if (fCnt === 0 && qCnt === 0 && !q) continue;
      if (q) {
        const matchCountry = (c.country || "").toLowerCase().includes(q);
        const matchH3 = c.h3.toLowerCase().includes(q);
        if (!matchCountry && !matchH3) continue;
      }
      const iwi = c.iwi[pIdx] !== null ? c.iwi[pIdx] : 50;
      // Score prioritizes poorest quintile cells with quakes or high fire counts
      const score = qCnt * 500 + fCnt * (c.currentQuintile === 1 ? 2.5 : 1.0) - iwi * 0.5;
      candidates.push({ cell: c, fCnt, qCnt, iwi, score });
    }

    candidates.sort((a, b) => b.score - a.score);
    const top = candidates.slice(0, 18);

    let html = "";
    for (let i = 0; i < top.length; i++) {
      const item = top[i];
      const c = item.cell;
      html +=
        '<div class="hotspot-item" data-cell-idx="' + c.idx + '">' +
          '<span class="hotspot-name">' + escapeHTML(c.country) + ' <span style="color:#7f91a8;font-weight:400;">(<span class="num">' + c.h3.slice(0, 6) + '</span>)</span></span>' +
          '<span class="hotspot-meta">' +
            '<span style="color:#7dd3fc">IWI <span class="num">' + item.iwi.toFixed(1) + '</span></span>' +
            (item.qCnt > 0 ? '<span style="color:#38bdf8"><span class="num">' + item.qCnt + '</span>◎</span>' : '') +
            '<span style="color:#f5b82e"><span class="num">' + item.fCnt + '</span>🔥</span>' +
          '</span>' +
        '</div>';
    }
    listEl.innerHTML = html || '<div class="inspector-empty">No matching hexagons found.</div>';

    const items = listEl.querySelectorAll(".hotspot-item");
    items.forEach(el => {
      el.addEventListener("click", () => {
        const idx = parseInt(el.getAttribute("data-cell-idx"), 10);
        const cell = cells[idx];
        if (!cell) return;
        const matchingQuake = quakesData.find(qk => (useR4 ? qk.r4Idx : qk.r3Idx) === idx) || null;
        state.pinnedItem = { cell, quake: matchingQuake };
        state.hoveredItem = null;
        flyTo(cell.lat, cell.lng, 185);
        updateInspectorPanel();
        updateHighlightHexRing();
      });
    });
  }

  // --------------------------------------------------------------------------
  // 11. Pointer Raycasting & Hover / Tap Picking
  // --------------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const tempProjVec = new THREE.Vector3();

  function pickAtPointer(clientX, clientY) {
    if (!renderer || !camera) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    pointerNDC.x = (x / rect.width) * 2 - 1;
    pointerNDC.y = -(y / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNDC, camera);
    const camPos = camera.position;

    // 1. Check screen-space proximity to visible front-hemisphere Earthquakes
    let bestQuake = null;
    let bestQuakeDistPx = 18;
    if (state.showQuakes) {
      for (let i = 0; i < quakesData.length; i++) {
        const q = quakesData[i];
        const qVec = latLngToVec3(q.lat, q.lng, q.renderRadius || (GLOBE_RADIUS + 0.5));
        if (qVec.dot(camPos) < 95 * 95) continue; // back hemisphere
        tempProjVec.copy(qVec).project(camera);
        const sx = (tempProjVec.x * 0.5 + 0.5) * rect.width;
        const sy = (-tempProjVec.y * 0.5 + 0.5) * rect.height;
        const dPx = Math.hypot(sx - x, sy - y);
        if (dPx < bestQuakeDistPx) {
          bestQuakeDistPx = dPx;
          bestQuake = q;
        }
      }
    }

    // 2. Raycast against HexMesh (if visible) or Earth sphere to get exact (lat, lng) & Hexagon
    let hitCell = null;
    let hitLatLng = null;
    const cells = getActiveCells();

    if (state.showWealth && hexMesh) {
      const hexHits = raycaster.intersectObject(hexMesh, false);
      if (hexHits.length > 0) {
        const faceIndex = hexHits[0].faceIndex;
        if (faceIndex !== undefined && hexGeometryMeta && hexGeometryMeta.triToCellIdx) {
          const cIdx = hexGeometryMeta.triToCellIdx[faceIndex];
          if (cIdx >= 0 && cIdx < cells.length) {
            hitCell = cells[cIdx];
          }
        }
        hitLatLng = vec3ToLatLng(hexHits[0].point);
      }
    }

    if (!hitLatLng && earthMesh) {
      const sphereHits = raycaster.intersectObject(earthMesh, false);
      if (sphereHits.length > 0) {
        hitLatLng = vec3ToLatLng(sphereHits[0].point);
        if (!hitCell && state.showWealth && typeof window.h3 !== "undefined") {
          const h3Id = window.h3.latLngToCell(hitLatLng.lat, hitLatLng.lng, state.h3Res);
          const map = state.h3Res === 4 ? r4Map : r3Map;
          if (map.has(h3Id)) {
            hitCell = cells[map.get(h3Id)];
          }
        }
      }
    }

    // 3. Check if cursor is directly over a visible Fire hotspot
    let bestFire = null;
    if (state.showFires && hitLatLng) {
      const filter = state.fireFilter;
      // Angular search radius scales with camera zoom
      const maxDeg = (state.camDist / 255) * 1.15;
      const maxDeg2 = maxDeg * maxDeg;
      let bestScore = -Infinity;

      for (let i = 0; i < firesData.length; i++) {
        const f = firesData[i];
        if (filter !== "all" && f.daynight !== filter) continue;
        const dLat = f.lat - hitLatLng.lat;
        if (Math.abs(dLat) > maxDeg) continue;
        const dLng = (f.lng - hitLatLng.lng) * Math.cos(hitLatLng.lat * DEG2RAD);
        const d2 = dLat * dLat + dLng * dLng;
        if (d2 < maxDeg2) {
          // Prefer closest fire, weighted slightly by FRP so bright hotspots are easy to pick
          const score = -d2 * 100 + Math.log2(f.frp + 2) * 0.08;
          if (score > bestScore) {
            bestScore = score;
            bestFire = f;
          }
        }
      }
    }

    // If a quake or fire was picked and we don't yet have its underlying African hexagon, attach it!
    if (!hitCell && state.showWealth) {
      const refHazard = bestQuake || bestFire;
      if (refHazard) {
        const cIdx = state.h3Res === 4 ? refHazard.r4Idx : refHazard.r3Idx;
        if (cIdx >= 0 && cIdx < cells.length) {
          hitCell = cells[cIdx];
        }
      }
    }

    if (!bestQuake && !bestFire && !hitCell) return null;
    return {
      quake: bestQuake,
      fire: bestFire,
      cell: hitCell
    };
  }

  function updateFloatingTooltip(clientX, clientY, item) {
    const tooltip = document.getElementById("floating-tooltip");
    if (!tooltip) return;
    if (!item || state.isDragging || window.innerWidth <= 1080) {
      tooltip.classList.remove("visible");
      return;
    }
    tooltip.innerHTML = renderDetailsHTML(item, true);
    tooltip.classList.add("visible");

    const pad = 16;
    const tw = tooltip.offsetWidth || 260;
    const th = tooltip.offsetHeight || 160;
    let left = clientX + pad;
    let top = clientY + pad;
    if (left + tw > window.innerWidth - 12) left = clientX - tw - pad;
    if (top + th > window.innerHeight - 12) top = clientY - th - pad;
    tooltip.style.left = Math.max(8, left) + "px";
    tooltip.style.top = Math.max(8, top) + "px";
  }

  // --------------------------------------------------------------------------
  // 12. Camera Navigation & Interaction Events
  // --------------------------------------------------------------------------
  function stopAutoRotateOnUserInteraction() {
    if (state.autoRotate) {
      state.autoRotate = false;
      const btn = document.getElementById("btn-autorotate");
      if (btn) btn.classList.remove("btn-active");
    }
  }

  function flyTo(lat, lng, dist) {
    state.targetLat = clamp(lat, -78, 78);
    state.targetLng = lng;
    if (dist !== undefined) {
      state.targetDist = clamp(dist, 132, 850);
    }
  }

  function updateCameraPositionImmediate() {
    state.camLat = state.targetLat;
    state.camLng = state.targetLng;
    state.camDist = state.targetDist;
    const pos = latLngToVec3(state.camLat, state.camLng, state.camDist);
    camera.position.copy(pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
  }

  function setupInteractionEvents() {
    const container = document.getElementById("globe-container");
    if (!container) return;

    const touches = new Map();
    const separation = () => {
      const [a,b] = touches.values();
      return Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY));
    };
    container.addEventListener('pointercancel', e => {
      touches.delete(e.pointerId);
      state.isDragging = false;
    });
    // Mouse / Pointer events
    container.addEventListener("pointerdown", (e) => {
      stopAutoRotateOnUserInteraction();
      if (e.pointerType === "touch") touches.set(e.pointerId,e);
      state.isDragging = true;
      state.dragMoved = touches.size > 1;
      state.pointerDownX = e.clientX;
      state.pointerDownY = e.clientY;
      state.lastPointerX = e.clientX;
      state.lastPointerY = e.clientY;
    });

    window.addEventListener("pointermove", (e) => {
      if (touches.has(e.pointerId)) {
        const before = touches.size === 2 ? separation() : 0;
        touches.set(e.pointerId,e);
        if (before) {
          state.userZoomed = true;
          state.dragMoved = true;
          state.targetDist = clamp(state.targetDist * before / separation(),132,850);
          return;
        }
      }
      if (state.isDragging) {
        const dx = e.clientX - state.lastPointerX;
        const dy = e.clientY - state.lastPointerY;
        state.lastPointerX = e.clientX;
        state.lastPointerY = e.clientY;
        if (Math.hypot(e.clientX - state.pointerDownX, e.clientY - state.pointerDownY) > 4) {
          state.dragMoved = true;
        }
        const rotScale = (state.camDist / 255) * 0.24;
        state.targetLng -= dx * rotScale;
        state.targetLat = clamp(state.targetLat + dy * rotScale, -78, 78);
        updateFloatingTooltip(0, 0, null);
        return;
      }

      // Only raycast when pointer is over the globe container
      if (e.target && e.target.id === "globe-canvas") {
        const picked = pickAtPointer(e.clientX, e.clientY);
        state.hoveredItem = picked;
        container.style.cursor = picked ? "pointer" : "grab";
        updateFloatingTooltip(e.clientX, e.clientY, picked);
        updateInspectorPanel();
        updateHighlightHexRing();
      } else if (state.hoveredItem) {
        state.hoveredItem = null;
        updateFloatingTooltip(0, 0, null);
        updateInspectorPanel();
        updateHighlightHexRing();
      }
    });

    window.addEventListener("pointerup", (e) => {
      touches.delete(e.pointerId);
      if (!state.isDragging) return;
      state.isDragging = false;
      if (!state.dragMoved && e.target && e.target.id === "globe-canvas") {
        const picked = pickAtPointer(e.clientX, e.clientY);
        state.pinnedItem = picked;
        state.hoveredItem = picked;
        if (picked && window.innerWidth <= 1080) {
          setMobileTab("inspector");
        }
        updateInspectorPanel();
        updateHighlightHexRing();
      }
    });

    // Mouse wheel zoom
    container.addEventListener("wheel", (e) => {
      e.preventDefault();
      stopAutoRotateOnUserInteraction();
      state.userZoomed = true;
      const zoomFactor = e.deltaY > 0 ? 1.09 : 0.91;
      state.targetDist = clamp(state.targetDist * zoomFactor, 132, 850);
    }, { passive: false });

    // Window resize
    window.addEventListener("resize", () => {
      if (!renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h);
      updateCameraViewportOffset(w, h);
    });
  }

  // --------------------------------------------------------------------------
  // 13. UI Controls, Legend, Timeline, Replay & Live Earthquake Refresh
  // --------------------------------------------------------------------------
  function updateLegendUI() {
    const titleEl = document.getElementById("legend-wealth-title");
    const scaleTypeEl = document.getElementById("legend-wealth-scale-type");
    const barEl = document.getElementById("legend-wealth-bar");
    const labelsEl = document.getElementById("legend-wealth-labels");
    const noteEl = document.getElementById("legend-wealth-note");
    const badgeEl = document.getElementById("active-mode-badge");
    const quickChangeBtn = document.getElementById("btn-quick-change");

    const extrudeText = state.extrudeByPoverty
      ? "<strong>3D Height:</strong> Poverty (<span class=\"num\">100</span> − IWI)."
      : "<strong>3D Height:</strong> Flat on globe surface (extrusion off).";

    const mSwatch = document.getElementById("m-wealth-swatch");
    const mLbl = document.getElementById("m-wealth-lbl");
    const pText = PERIODS[state.periodIdx].replace("-", "–");

    if (state.wealthMode === "change") {
      if (titleEl) titleEl.innerHTML = 'Wealth Change since <span class="num">1990–92</span> (ΔIWI)';
      if (scaleTypeEl) scaleTypeEl.textContent = "Rust · Grey · Teal";
      if (barEl) barEl.className = "gradient-bar gradient-wealth-div";
      if (labelsEl) {
        labelsEl.innerHTML = '<span><span class="num">−8</span> (Decline)</span><span><span class="num">0</span> (Grey)</span><span class="num">+12</span><span><span class="num">+26+</span> (Gain)</span>';
      }
      if (noteEl) {
        noteEl.innerHTML = '<strong>Colour:</strong> ΔIWI from <span class="num">1990–92</span> to <span class="num">' + pText + '</span> (rust-brown = decline, neutral grey = little/no change, green-teal = gain) · ' + extrudeText;
      }
      if (badgeEl) badgeEl.innerHTML = 'ΔIWI vs <span class="num">90–92</span>';
      if (quickChangeBtn) quickChangeBtn.classList.add("btn-active");
      if (mSwatch) mSwatch.className = "m-grad-swatch gradient-wealth-div";
      if (mLbl) mLbl.innerHTML = 'ΔIWI <span class="num">−8→+26</span>';
    } else {
      if (titleEl) titleEl.innerHTML = 'Household Wealth (IWI, <span class="num">0–100</span>)';
      if (scaleTypeEl) scaleTypeEl.textContent = "Sequential";
      if (barEl) barEl.className = "gradient-bar gradient-wealth-seq";
      if (labelsEl) {
        labelsEl.innerHTML = '<span><span class="num">10</span> (Poorest)</span><span class="num">25</span><span class="num">40</span><span><span class="num">60+</span> (Richest)</span>';
      }
      if (noteEl) {
        noteEl.innerHTML = '<strong>Colour:</strong> Mean IWI (<span class="num">0–100</span>) of ~<span class="num">6.7</span> km settled pixels in <span class="num">' + pText + '</span> · ' + extrudeText;
      }
      if (badgeEl) badgeEl.innerHTML = 'IWI <span class="num">0–100</span>';
      if (quickChangeBtn) quickChangeBtn.classList.remove("btn-active");
      if (mSwatch) mSwatch.className = "m-grad-swatch gradient-wealth-seq";
      if (mLbl) mLbl.innerHTML = 'IWI <span class="num">10–60+</span>';
    }
  }

  function setPeriodIndex(idx) {
    state.periodIdx = clamp(idx, 0, PERIODS.length - 1);
    const lbl = document.getElementById("current-period-label");
    if (lbl) lbl.textContent = PERIODS[state.periodIdx].replace("-", "–");

    const stepBtns = document.querySelectorAll(".period-step");
    stepBtns.forEach((btn, i) => {
      btn.classList.toggle("active", i === state.periodIdx);
      btn.setAttribute("aria-checked", i === state.periodIdx ? "true" : "false");
    });

    updateWealthHexAttributes();
    updateExposurePanel();
    updateLegendUI();
    updateInspectorPanel();
  }

  function togglePlayTimeline() {
    state.isPlayingTimeline = !state.isPlayingTimeline;
    const iconEl = document.getElementById("play-timeline-icon");
    const textEl = document.getElementById("play-timeline-text");
    if (state.isPlayingTimeline) {
      if (iconEl) iconEl.textContent = "⏸";
      if (textEl) textEl.textContent = "Pause";
      // If at the final period when Play is pressed, start from 1990-1992
      if (state.periodIdx === PERIODS.length - 1) {
        setPeriodIndex(0);
      }
      state.timelineTimer = setInterval(() => {
        const next = (state.periodIdx + 1) % PERIODS.length;
        setPeriodIndex(next);
      }, 1100);
    } else {
      if (iconEl) iconEl.textContent = "▶";
      if (textEl) textEl.textContent = "Play";
      if (state.timelineTimer) {
        clearInterval(state.timelineTimer);
        state.timelineTimer = null;
      }
    }
  }

  function setWealthMode(mode) {
    state.wealthMode = mode;
    // If switching to "Change since 1990-1992" while on period 0 (1990-1992), jump to 2017-2019 so the 30-year change is immediately visible
    if (mode === "change" && state.periodIdx === 0) {
      state.periodIdx = PERIODS.length - 1;
    }
    document.getElementById("mode-iwi").classList.toggle("active", mode === "iwi");
    document.getElementById("mode-change").classList.toggle("active", mode === "change");
    const mIwi = document.getElementById("m-mode-iwi");
    const mChg = document.getElementById("m-mode-change");
    if (mIwi) mIwi.classList.toggle("active", mode === "iwi");
    if (mChg) mChg.classList.toggle("active", mode === "change");
    setPeriodIndex(state.periodIdx);
  }

  function setH3Resolution(res) {
    if (state.h3Res === res) return;
    state.h3Res = res;
    document.getElementById("res-r3").classList.toggle("active", res === 3);
    document.getElementById("res-r4").classList.toggle("active", res === 4);
    const mR3 = document.getElementById("m-res-r3");
    const mR4 = document.getElementById("m-res-r4");
    if (mR3) mR3.classList.toggle("active", res === 3);
    if (mR4) mR4.classList.toggle("active", res === 4);
    state.hoveredItem = null;
    state.pinnedItem = null;
    buildWealthHexLayer();
    updateExposurePanel();
    updateInspectorPanel();
  }

  function setMobileTab(tabName) {
    document.body.classList.remove("mobile-tab-globe","mobile-tab-exposure", "mobile-tab-inspector", "mobile-tab-legend", "mobile-tab-hotspots");
    if (tabName && tabName !== "exposure") {
      document.body.classList.add("mobile-tab-" + tabName);
    }
    document.querySelectorAll("[data-mobile-tab]").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-mobile-tab") === tabName);
    });
  }

  // 30-Second Earthquake Week Replay
  function startQuakeReplay() {
    state.isReplayingQuakes = true;
    state.replayStartWallMs = performance.now();
    if (!state.showQuakes) {
      state.showQuakes = true;
      document.getElementById("chk-quakes").checked = true;
      if (quakesMesh) quakesMesh.visible = true;
    }
    const btn = document.getElementById("btn-replay-quakes");
    if (btn) btn.classList.add("is-replaying");
    document.getElementById("replay-icon").textContent = "⏹";
    document.getElementById("replay-btn-text").textContent = "Stop Replay";
    document.getElementById("replay-banner").classList.add("active");
  }

  function stopQuakeReplay() {
    state.isReplayingQuakes = false;
    const btn = document.getElementById("btn-replay-quakes");
    if (btn) btn.classList.remove("is-replaying");
    document.getElementById("replay-icon").textContent = "▶";
    document.getElementById("replay-btn-text").textContent = "Replay Week (30s)";
    document.getElementById("replay-banner").classList.remove("active");

    // Restore all earthquakes to full visibility
    if (quakesMesh) {
      const attr = quakesMesh.geometry.attributes.aReplayState;
      const arr = attr.array;
      for (let i = 0; i < arr.length; i++) arr[i] = 1.0;
      attr.needsUpdate = true;
    }
  }

  function updateQuakeReplayFrame(nowMs) {
    if (!state.isReplayingQuakes || !quakesMesh) return;
    const elapsed = nowMs - state.replayStartWallMs;
    const progress = clamp(elapsed / state.replayDurationMs, 0, 1);
    const curSimTime = lerp(state.quakeMinTimeMs, state.quakeMaxTimeMs, progress);
    const windowSpan = Math.max(1, state.quakeMaxTimeMs - state.quakeMinTimeMs);
    const burstWindowMs = windowSpan * 0.08; // 8% of week (~2.4s of replay) emits a bright burst

    const attr = quakesMesh.geometry.attributes.aReplayState;
    const arr = attr.array;
    const vertsPerQuake = (QUAKE_GRID_N + 1) * (QUAKE_GRID_N + 1);

    let triggeredCount = 0;
    for (let i = 0; i < quakesData.length; i++) {
      const q = quakesData[i];
      let val = 0.0;
      if (q.timeMs <= curSimTime) {
        triggeredCount++;
        const age = curSimTime - q.timeMs;
        if (age < burstWindowMs) {
          val = 1.0 + 1.5 * (1.0 - age / burstWindowMs);
        } else {
          val = 0.85;
        }
      }
      const vBase = i * vertsPerQuake;
      for (let k = 0; k < vertsPerQuake; k++) {
        arr[vBase + k] = val;
      }
    }
    attr.needsUpdate = true;

    const timeLbl = document.getElementById("replay-time-lbl");
    if (timeLbl) timeLbl.textContent = formatUTC(curSimTime);
    const progBar = document.getElementById("replay-progress-bar");
    if (progBar) progBar.style.width = (progress * 100).toFixed(1) + "%";
    const countLbl = document.getElementById("replay-count-lbl");
    if (countLbl) countLbl.innerHTML = '<span class="num">' + triggeredCount + ' / ' + quakesData.length + '</span> quakes';

    if (progress >= 1.0) {
      setTimeout(() => {
        if (state.isReplayingQuakes) stopQuakeReplay();
      }, 600);
    }
  }

  // Live USGS Earthquakes Refresh with silent fallback to bundled data
  async function refreshLiveEarthquakes() {
    const textEl = document.getElementById("refresh-quakes-text");
    const dotEl = document.getElementById("quake-status-dot");
    if (textEl) textEl.textContent = "Refreshing…";

    try {
      const ctrl = new AbortController();
      const timeoutId = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch(
        "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson",
        { signal: ctrl.signal }
      );
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const geojson = await res.json();
      if (!geojson || !Array.isArray(geojson.features) || geojson.features.length === 0) {
        throw new Error("Empty feed");
      }

      ingestQuakesGeoJSON(geojson);
      recomputeCellHazardCounts();
      buildQuakesLayer();
      updateExposurePanel();
      updateInspectorPanel();

      if (textEl) textEl.textContent = "Live USGS (" + quakesData.length + ")";
      if (dotEl) {
        dotEl.style.background = "#4ade80";
        dotEl.style.boxShadow = "0 0 8px #4ade80";
      }
    } catch (err) {
      // Fall back silently to bundled USGS_QUAKES_WEEK without console errors
      if (window.USGS_QUAKES_WEEK) {
        ingestQuakesGeoJSON(window.USGS_QUAKES_WEEK);
        recomputeCellHazardCounts();
        buildQuakesLayer();
        updateExposurePanel();
        updateInspectorPanel();
      }
      if (textEl) textEl.textContent = "2 Nov 2026 (" + quakesData.length + ")";
    }
  }

  function takeScreenshot() {
    if (!renderer || !scene || !camera) return;
    renderer.render(scene, camera);
    try {
      const dataUrl = renderer.domElement.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = "ai-gdl-hazard-globe-" + PERIODS[state.periodIdx] + ".png";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e) {
      // Ignore security errors if any
    }
  }

  function setupUIControls() {
    // Generate 10 timeline period step buttons
    const stepsContainer = document.getElementById("timeline-steps");
    if (stepsContainer) {
      let html = "";
      for (let i = 0; i < PERIODS.length; i++) {
        const p = PERIODS[i];
        const shortLbl = p.slice(2, 4) + "–" + p.slice(7, 9);
        const isAct = i === state.periodIdx;
        html +=
          '<button type="button" class="period-step' + (isAct ? " active" : "") + '" ' +
          'role="radio" aria-checked="' + (isAct ? "true" : "false") + '" ' +
          'data-period-idx="' + i + '" title="Period ' + p + '">' +
          shortLbl +
          '</button>';
      }
      stepsContainer.innerHTML = html;
      stepsContainer.querySelectorAll(".period-step").forEach(btn => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.getAttribute("data-period-idx"), 10);
          if (state.isPlayingTimeline) togglePlayTimeline();
          setPeriodIndex(idx);
        });
      });
    }

    // Play / Pause timeline
    document.getElementById("btn-play-timeline").addEventListener("click", togglePlayTimeline);

    // Wealth mode buttons
    document.getElementById("mode-iwi").addEventListener("click", () => setWealthMode("iwi"));
    document.getElementById("mode-change").addEventListener("click", () => setWealthMode("change"));
    const mModeIwi = document.getElementById("m-mode-iwi");
    const mModeChg = document.getElementById("m-mode-change");
    if (mModeIwi) mModeIwi.addEventListener("click", () => setWealthMode("iwi"));
    if (mModeChg) mModeChg.addEventListener("click", () => setWealthMode("change"));

    document.getElementById("btn-quick-change").addEventListener("click", () => {
      setWealthMode(state.wealthMode === "change" ? "iwi" : "change");
    });

    // H3 Resolution buttons
    document.getElementById("res-r3").addEventListener("click", () => setH3Resolution(3));
    document.getElementById("res-r4").addEventListener("click", () => setH3Resolution(4));
    const mResR3 = document.getElementById("m-res-r3");
    const mResR4 = document.getElementById("m-res-r4");
    if (mResR3) mResR3.addEventListener("click", () => setH3Resolution(3));
    if (mResR4) mResR4.addEventListener("click", () => setH3Resolution(4));

    // Mobile dock tabs
    document.querySelectorAll("[data-mobile-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        setMobileTab(btn.getAttribute("data-mobile-tab"));
      });
    });

    // Layer checkboxes
    document.getElementById("chk-extrude").addEventListener("change", (e) => {
      state.extrudeByPoverty = e.target.checked;
      updateWealthHexAttributes();
      updateLegendUI();
    });

    document.getElementById("chk-wealth").addEventListener("change", (e) => {
      state.showWealth = e.target.checked;
      if (hexMesh) hexMesh.visible = state.showWealth;
      if (hexWireMesh) hexWireMesh.visible = state.showWealth;
      updateFiresElevation();
      updateQuakesElevation();
      updateHighlightHexRing();
    });

    document.getElementById("chk-fires").addEventListener("change", (e) => {
      state.showFires = e.target.checked;
      if (firesPoints) firesPoints.visible = state.showFires;
    });

    document.querySelectorAll("[data-fire-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.fireFilter = btn.getAttribute("data-fire-filter");
        document.querySelectorAll("[data-fire-filter]").forEach(b => b.classList.toggle("active", b === btn));
        updateFiresFilter();
      });
    });

    document.getElementById("chk-quakes").addEventListener("change", (e) => {
      state.showQuakes = e.target.checked;
      if (quakesMesh) quakesMesh.visible = state.showQuakes;
    });

    document.getElementById("chk-borders").addEventListener("change", (e) => {
      state.showBorders = e.target.checked;
      if (bordersLine) bordersLine.visible = state.showBorders;
    });

    document.getElementById("chk-terminator").addEventListener("change", (e) => {
      state.showTerminator = e.target.checked;
      if (terminatorGroup) terminatorGroup.visible = state.showTerminator;
    });

    // Header actions
    document.getElementById("btn-fly-africa").addEventListener("click", () => {
      stopAutoRotateOnUserInteraction();
      state.userZoomed = false;
      flyTo(2.5, 20.5, getDefaultAfricaDist(window.innerWidth));
    });

    document.getElementById("btn-replay-quakes").addEventListener("click", () => {
      if (state.isReplayingQuakes) stopQuakeReplay();
      else startQuakeReplay();
    });

    document.getElementById("btn-stop-replay").addEventListener("click", stopQuakeReplay);

    document.getElementById("btn-refresh-quakes").addEventListener("click", refreshLiveEarthquakes);

    document.getElementById("btn-autorotate").addEventListener("click", (e) => {
      state.autoRotate = !state.autoRotate;
      e.currentTarget.classList.toggle("btn-active", state.autoRotate);
    });

    document.getElementById("btn-screenshot").addEventListener("click", takeScreenshot);

    // Zoom buttons
    document.getElementById("btn-zoom-in").addEventListener("click", () => {
      stopAutoRotateOnUserInteraction();
      state.userZoomed = true;
      state.targetDist = clamp(state.targetDist * 0.84, 132, 850);
    });
    document.getElementById("btn-zoom-out").addEventListener("click", () => {
      stopAutoRotateOnUserInteraction();
      state.userZoomed = true;
      state.targetDist = clamp(state.targetDist * 1.18, 132, 850);
    });

    // Hotspots list mode & search
    document.querySelectorAll("[data-list-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.listMode = btn.getAttribute("data-list-mode");
        document.querySelectorAll("[data-list-mode]").forEach(b => b.classList.toggle("active", b === btn));
        updateHotspotsList();
      });
    });

    const searchInput = document.getElementById("hotspot-search");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.searchQuery = e.target.value || "";
        updateHotspotsList();
      });
    }
  }

  // --------------------------------------------------------------------------
  // 14. Main Render & Animation Loop
  // --------------------------------------------------------------------------
  function animate(nowMs) {
    requestAnimationFrame(animate);

    const elapsedSec = (nowMs - startWallTime) * 0.001;

    // Gentle auto-rotation (keeps Africa framed for the first few seconds, then gently drifts)
    if (state.autoRotate && !state.isDragging && elapsedSec > 1.8) {
      state.targetLng += 0.025;
    }

    // Smooth camera damping
    state.camLat = lerp(state.camLat, state.targetLat, 0.12);
    state.camLng = lerp(state.camLng, state.targetLng, 0.12);
    state.camDist = lerp(state.camDist, state.targetDist, 0.14);

    const camPos = latLngToVec3(state.camLat, state.camLng, state.camDist);
    camera.position.copy(camPos);
    camera.lookAt(0, 0, 0);

    // Update shader time for animated earthquake shockwave rings (starts at 14.0s so rings are visible at frame 0)
    if (quakesMaterial) {
      quakesMaterial.uniforms.uTime.value = 14.0 + elapsedSec;
    }

    if (state.isReplayingQuakes) {
      updateQuakeReplayFrame(nowMs);
    }

    renderer.render(scene, camera);
  }

  // --------------------------------------------------------------------------
  // 15. Boot
  // --------------------------------------------------------------------------
  document.getElementById('open-notes').onclick = () => document.getElementById('globe-notes').showModal();

  function showFallback(message) {
    document.querySelectorAll('body > :not(.top-header,dialog)').forEach(el => el.style.display = 'none');
    document.querySelector('.header-actions').hidden = true;
    document.querySelector('.header-actions').style.display = 'none';
    const note = document.createElement('p');
    note.className = 'no-globe';
    note.textContent = message + ' ';
    const link = document.createElement('a');
    link.href = '/research/?theme=earth';
    link.textContent = 'Read the earth observation papers →';
    note.append(link);
    document.body.append(note);
  }

  function boot() {
    if (!window.THREE || !window.h3 || !window.LAB_WEALTH_H3_R4 || !window.LAB_WEALTH_H3_R3 || !window.FIRMS_MODIS_24H_CSV || !window.USGS_QUAKES_WEEK) {
      showFallback('The data could not load. Please reload this page.');
      return;
    }
    initData();
    try { initThreeScene(); }
    catch (error) {
      showFallback('This interactive globe needs WebGL. Use a browser with graphics acceleration enabled.');
      return;
    }
    setupUIControls();
    setMobileTab("globe");
    setupInteractionEvents();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) stopAutoRotateOnUserInteraction();
    updateExposurePanel();
    updateLegendUI();
    updateInspectorPanel();
    // Render frame 0 synchronously so the very first paint has the complete 3D globe
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

(function () {
  'use strict';

  const Polyhedra = window.Polyhedra;
  if (!Polyhedra) {
    return;
  }

  const SHAPES = Polyhedra.SHAPES;
  const PLATONIC = Polyhedra.PLATONIC;
  const COORDINATION = Polyhedra.COORDINATION;
  const ARCHIMEDEAN = Polyhedra.ARCHIMEDEAN;
  const buildPolyhedron = Polyhedra.buildPolyhedron;

  const canvas = document.getElementById('polyhedron-canvas');
  if (!canvas) {
    return;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  const captionEl = document.getElementById('shape-caption');
  const platonicSelect = document.getElementById('platonic-select');
  const cnSelect = document.getElementById('cn-select');
  const coordShapeSelect = document.getElementById('coordination-shape-select');
  const archimedeanSelect = document.getElementById('archimedean-select');
  const faceOpacityInput = document.getElementById('face-opacity');
  const faceOpacityValue = document.getElementById('face-opacity-value');
  const opacityControl = document.querySelector('.opacity-control');
  const platonicRow = document.querySelector('.platonic-row');
  const coordinationRow = document.querySelector('.coordination-row');
  const archimedeanRow = document.querySelector('.archimedean-row');
  const paletteButtons = Array.prototype.slice.call(
    document.querySelectorAll('.swatch[data-mark-color]')
  );
  const viewTabs = Array.prototype.slice.call(
    document.querySelectorAll('.view-tab[data-view]')
  );

  const toggles = {
    faces: document.getElementById('toggle-faces'),
    edges: document.getElementById('toggle-edges'),
    vertices: document.getElementById('toggle-vertices'),
    spokes: document.getElementById('toggle-spokes'),
    axes: document.getElementById('toggle-axes'),
    ballstick: document.getElementById('toggle-ballstick')
  };

  const VIEWS = ['point-group', 'polyhedra'];
  const viewPanels = {
    'point-group': document.getElementById('point-group-panel'),
    polyhedra: document.getElementById('polyhedra-panel')
  };
  let activeView = 'point-group';

  const TAU = Math.PI * 2;
  const CAMERA_DISTANCE = 6.0;
  const VERTICAL_FOV = (23 * Math.PI) / 180;
  const FOCAL_LENGTH = 1 / Math.tan(VERTICAL_FOV / 2);
  const FACE_COLOR = '#c9c9c9';
  const EDGE_COLOR = '#202122';
  const SPOKE_COLOR = 'rgba(32, 33, 34, 0.70)';
  const VERTEX_COLOR = '#000000';
  const EDGE_WIDTH = 1.2;
  const VERTEX_RADIUS = 2.2;
  const BACK_EDGE_WIDTH = 1;
  const BACK_VERTEX_RADIUS = 1.9;
  const BACK_FACE_ALPHA = 0.45;
  const AXIS_LENGTH = 0.9;
  const AXIS_COLORS = ['#d62728', '#2ca02c', '#1f77b4'];
  const BALLSTICK_VERTEX_FACTOR = 5;
  const BALLSTICK_EDGE_FACTOR = 4;
  const PITCH_LIMIT = 1.45;

  const state = {
    shapeKey: 'tetrahedron',
    yaw: 0,
    pitch: 0,
    width: 1,
    height: 1,
    dpr: 1,
    dragging: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
    pointerDownX: 0,
    pointerDownY: 0,
    pointerMoved: false,
    showFaces: true,
    showEdges: true,
    showVertices: true,
    showSpokes: false,
    showAxes: false,
    showBallstick: false,
    faceOpacity: 0.75,
    selectedMarkColor: 'none'
  };

  const marks = {
    vertices: new Map(),
    edges: new Map(),
    faces: new Map()
  };

  const geometryCache = new Map();
  let drawFrame = 0;
  let resizeFrame = 0;

  function edgeKey(a, b) {
    return a < b ? a + ':' + b : b + ':' + a;
  }

  function getGeometry(key) {
    if (!geometryCache.has(key)) {
      const geometry = buildPolyhedron(SHAPES[key].vertices);
      const edgesByKey = new Map();

      geometry.edges.forEach(function (edge) {
        edgesByKey.set(edgeKey(edge.a, edge.b), edge);
      });

      geometry.faces.forEach(function (face, faceIndex) {
        face.index = faceIndex;
        face.edgeKeys = [];
        for (let i = 0; i < face.indices.length; i++) {
          const a = face.indices[i];
          const b = face.indices[(i + 1) % face.indices.length];
          face.edgeKeys.push(edgeKey(a, b));
        }
      });

      geometry.edgesByKey = edgesByKey;
      geometry.allEdgeKeys = Array.from(edgesByKey.keys());
      geometry.allIndices = geometry.vertices.map(function (_, index) {
        return index;
      });
      geometryCache.set(key, geometry);
    }

    return geometryCache.get(key);
  }

  function faceColor(face) {
    return marks.faces.get(face.index) || FACE_COLOR;
  }

  function edgeColor(key) {
    return marks.edges.get(key) || EDGE_COLOR;
  }

  function vertexColor(index) {
    return marks.vertices.get(index) || VERTEX_COLOR;
  }

  function currentVertexRadius(back) {
    const base = back ? BACK_VERTEX_RADIUS : VERTEX_RADIUS;
    return base * (state.showBallstick ? BALLSTICK_VERTEX_FACTOR : 1);
  }

  function currentEdgeWidth(back) {
    const base = back ? BACK_EDGE_WIDTH : EDGE_WIDTH;
    return base * (state.showBallstick ? BALLSTICK_EDGE_FACTOR : 1);
  }

  function clearMarks() {
    marks.vertices.clear();
    marks.edges.clear();
    marks.faces.clear();
  }

  function setMark(type, key) {
    const target = marks[type];
    const currentColor = target.get(key) || null;

    if (
      state.selectedMarkColor === 'none' ||
      currentColor === state.selectedMarkColor
    ) {
      target.delete(key);
    } else {
      target.set(key, state.selectedMarkColor);
    }

    requestDraw();
  }

  function updatePalette() {
    paletteButtons.forEach(function (button) {
      const active =
        button.getAttribute('data-mark-color') === state.selectedMarkColor;
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function rotatePoint(point, yaw, pitch) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const x = point.x * cy - point.y * sy;
    const y = point.x * sy + point.y * cy;

    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    return {
      x: x,
      y: y * cp - point.z * sp,
      z: y * sp + point.z * cp
    };
  }

  function project(point) {
    const depth = Math.max(CAMERA_DISTANCE - point.y, 0.01);
    const scale = (FOCAL_LENGTH * state.height) / 2;

    return {
      x: state.width / 2 + (scale * point.x) / depth,
      y: state.height / 2 - (scale * point.z) / depth
    };
  }

  function requestDraw() {
    if (drawFrame) {
      return;
    }
    drawFrame = window.requestAnimationFrame(function () {
      drawFrame = 0;
      draw();
    });
  }

  function traceFace(indices, projected) {
    const first = projected[indices[0]];
    ctx.moveTo(first.x, first.y);

    for (let i = 1; i < indices.length; i++) {
      const point = projected[indices[i]];
      ctx.lineTo(point.x, point.y);
    }

    ctx.closePath();
  }

  function fillFaces(faces, projected, alpha) {
    if (faces.length === 0 || alpha <= 0) {
      return;
    }

    const groups = new Map();
    faces.forEach(function (face) {
      const color = faceColor(face);
      if (!groups.has(color)) {
        groups.set(color, []);
      }
      groups.get(color).push(face);
    });

    groups.forEach(function (group, color) {
      ctx.save();
      ctx.beginPath();
      group.forEach(function (face) {
        traceFace(face.indices, projected);
      });
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    });
  }

  function strokeEdgeKeys(keys, geometry, projected, width) {
    const count = keys.size !== undefined ? keys.size : keys.length;
    if (!count) {
      return;
    }

    const groups = new Map();
    keys.forEach(function (key) {
      const color = edgeColor(key);
      if (!groups.has(color)) {
        groups.set(color, []);
      }
      groups.get(color).push(key);
    });

    groups.forEach(function (group, color) {
      ctx.beginPath();
      group.forEach(function (key) {
        const edge = geometry.edgesByKey.get(key);
        const a = projected[edge.a];
        const b = projected[edge.b];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      });

      ctx.lineWidth = width || EDGE_WIDTH;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  }

  function strokeAllEdges(geometry, projected, width) {
    strokeEdgeKeys(
      geometry.allEdgeKeys,
      geometry,
      projected,
      width
    );
  }

  function fillVertices(indices, projected, radius) {
    const count = indices.size !== undefined ? indices.size : indices.length;
    if (!count) {
      return;
    }

    const groups = new Map();
    indices.forEach(function (index) {
      const color = vertexColor(index);
      if (!groups.has(color)) {
        groups.set(color, []);
      }
      groups.get(color).push(index);
    });

    groups.forEach(function (group, color) {
      ctx.beginPath();
      group.forEach(function (index) {
        const point = projected[index];
        ctx.moveTo(point.x + radius, point.y);
        ctx.arc(point.x, point.y, radius, 0, TAU);
      });
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  function strokeSpokes(geometry, projected) {
    ctx.save();
    ctx.beginPath();

    geometry.allIndices.forEach(function (index) {
      const point = projected[index];
      ctx.moveTo(state.width / 2, state.height / 2);
      ctx.lineTo(point.x, point.y);
    });

    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = SPOKE_COLOR;
    ctx.stroke();
    ctx.restore();
  }

  function drawAxes() {
    const origin = project(rotatePoint({ x: 0, y: 0, z: 0 }, state.yaw, state.pitch));
    const endpoints = [
      { x: AXIS_LENGTH, y: 0, z: 0 },
      { x: 0, y: AXIS_LENGTH, z: 0 },
      { x: 0, y: 0, z: AXIS_LENGTH }
    ];

    ctx.save();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';

    endpoints.forEach(function (endpoint, index) {
      const point = project(rotatePoint(endpoint, state.yaw, state.pitch));
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.lineTo(point.x, point.y);
      ctx.strokeStyle = AXIS_COLORS[index];
      ctx.stroke();
    });

    ctx.restore();
  }

  function pointInPolygon(x, y, indices, projected) {
    let inside = false;

    for (let i = 0, j = indices.length - 1; i < indices.length; j = i++) {
      const a = projected[indices[i]];
      const b = projected[indices[j]];
      const crosses =
        (a.y > y) !== (b.y > y) &&
        x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;

      if (crosses) {
        inside = !inside;
      }
    }

    return inside;
  }

  function distanceToSegmentSquared(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared > 0
      ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
      : 0;
    const x = ax + t * dx;
    const y = ay + t * dy;

    return (px - x) * (px - x) + (py - y) * (py - y);
  }

  function handleCanvasClick(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const geometry = getGeometry(state.shapeKey);
    const projected = geometry.vertices.map(function (point) {
      return project(rotatePoint(point, state.yaw, state.pitch));
    });

    const frontFaces = [];
    const frontVertices = new Set();
    const frontEdges = new Set();

    if (state.showFaces) {
      geometry.faces.forEach(function (face) {
        const center = rotatePoint(face.center, state.yaw, state.pitch);
        const normal = rotatePoint(face.normal, state.yaw, state.pitch);
        const facing =
          normal.x * -center.x +
          normal.y * (CAMERA_DISTANCE - center.y) +
          normal.z * -center.z;

        if (facing > 0) {
          frontFaces.push(face);
          face.indices.forEach(function (index) {
            frontVertices.add(index);
          });
          face.edgeKeys.forEach(function (key) {
            frontEdges.add(key);
          });
        }
      });
    }

    if (state.showVertices) {
      const candidates = state.showFaces
        ? frontVertices
        : geometry.allIndices;
      const limit = currentVertexRadius(false) + 4;
      let best = limit * limit;
      let hit = null;

      candidates.forEach(function (index) {
        const point = projected[index];
        const dx = x - point.x;
        const dy = y - point.y;
        const distanceSquared = dx * dx + dy * dy;

        if (distanceSquared <= best) {
          best = distanceSquared;
          hit = index;
        }
      });

      if (hit !== null) {
        setMark('vertices', hit);
        return;
      }
    }

    if (state.showEdges) {
      const candidates = state.showFaces
        ? frontEdges
        : geometry.allEdgeKeys;
      const limit = currentEdgeWidth(false) / 2 + 3;
      let best = limit * limit;
      let hit = null;

      candidates.forEach(function (key) {
        const edge = geometry.edgesByKey.get(key);
        const a = projected[edge.a];
        const b = projected[edge.b];
        const distanceSquared =
          distanceToSegmentSquared(x, y, a.x, a.y, b.x, b.y);

        if (distanceSquared <= best) {
          best = distanceSquared;
          hit = key;
        }
      });

      if (hit !== null) {
        setMark('edges', hit);
        return;
      }
    }

    if (state.showFaces && state.faceOpacity > 0.01) {
      for (let i = 0; i < frontFaces.length; i++) {
        const face = frontFaces[i];
        if (pointInPolygon(x, y, face.indices, projected)) {
          setMark('faces', face.index);
          return;
        }
      }
    }
  }

  function draw() {
    const geometry = getGeometry(state.shapeKey);
    const rotated = geometry.vertices.map(function (point) {
      return rotatePoint(point, state.yaw, state.pitch);
    });
    const projected = rotated.map(project);
    const vertexRadius = currentVertexRadius(false);
    const backVertexRadius = currentVertexRadius(true);
    const edgeWidth = currentEdgeWidth(false);
    const backEdgeWidth = currentEdgeWidth(true);

    const frontFaces = [];
    const backFaces = [];
    const frontVertices = new Set();
    const backVertices = new Set();
    const frontEdges = new Set();
    const backEdges = new Set();

    geometry.faces.forEach(function (face) {
      const center = rotatePoint(face.center, state.yaw, state.pitch);
      const normal = rotatePoint(face.normal, state.yaw, state.pitch);
      const facing =
        normal.x * -center.x +
        normal.y * (CAMERA_DISTANCE - center.y) +
        normal.z * -center.z;

      if (facing > 0) {
        frontFaces.push(face);
        face.indices.forEach(function (index) {
          frontVertices.add(index);
        });
        face.edgeKeys.forEach(function (key) {
          frontEdges.add(key);
        });
      } else if (!geometry.flat) {
        backFaces.push(face);
        face.indices.forEach(function (index) {
          backVertices.add(index);
        });
        face.edgeKeys.forEach(function (key) {
          backEdges.add(key);
        });
      }
    });

    // Silhouette elements belong to both hemispheres; draw them once,
    // with the crisp front layer.
    frontVertices.forEach(function (index) {
      backVertices.delete(index);
    });
    frontEdges.forEach(function (key) {
      backEdges.delete(key);
    });

    ctx.clearRect(0, 0, state.width, state.height);

    if (!state.showFaces) {
      if (state.showSpokes) {
        strokeSpokes(geometry, projected);
      }
      if (state.showEdges) {
        strokeAllEdges(geometry, projected, edgeWidth);
      }
      if (state.showVertices) {
        fillVertices(geometry.allIndices, projected, vertexRadius);
      }
      if (state.showAxes) {
        drawAxes();
      }
      return;
    }

    if (!geometry.flat && state.faceOpacity < 0.999) {
      const blur = state.faceOpacity * 1.2;

      ctx.save();
      if (blur > 0.05 && typeof ctx.filter === 'string') {
        ctx.filter = 'blur(' + blur.toFixed(2) + 'px)';
      }

      fillFaces(
        backFaces,
        projected,
        state.faceOpacity * BACK_FACE_ALPHA
      );

      if (state.showEdges) {
        strokeEdgeKeys(backEdges, geometry, projected, backEdgeWidth);
      }
      if (state.showVertices) {
        fillVertices(
          backVertices,
          projected,
          backVertexRadius
        );
      }
      if (state.showSpokes) {
        strokeSpokes(geometry, projected);
      }

      ctx.restore();
    }

    fillFaces(frontFaces, projected, state.faceOpacity);

    if (geometry.flat && state.showSpokes) {
      strokeSpokes(geometry, projected);
    }

    if (state.showEdges) {
      strokeEdgeKeys(frontEdges, geometry, projected, edgeWidth);
    }

    if (state.showVertices) {
      fillVertices(
        frontVertices,
        projected,
        vertexRadius
      );
    }

    if (state.showAxes) {
      drawAxes();
    }
  }

  function resize() {
    resizeFrame = 0;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(Math.round(width * dpr), 1);
    const pixelHeight = Math.max(Math.round(height * dpr), 1);

    state.width = width;
    state.height = height;
    state.dpr = dpr;

    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function scheduleResize() {
    if (resizeFrame) {
      return;
    }
    resizeFrame = window.requestAnimationFrame(resize);
  }

  function setView(view, focusTab) {
    if (VIEWS.indexOf(view) === -1) {
      return;
    }

    activeView = view;

    viewTabs.forEach(function (tab) {
      const active = tab.getAttribute('data-view') === view;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;

      if (active && focusTab) {
        tab.focus();
      }
    });

    VIEWS.forEach(function (key) {
      const panel = viewPanels[key];
      if (panel) {
        panel.hidden = key !== view;
      }
    });

    if (view === 'polyhedra') {
      scheduleResize();
    }
  }

  function addPlaceholder(select, text) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = text;
    option.disabled = true;
    option.selected = true;
    select.appendChild(option);
  }

  function populateCoordinationNumbers() {
    cnSelect.textContent = '';
    addPlaceholder(cnSelect, '选择');

    Object.keys(COORDINATION).forEach(function (cn) {
      const option = document.createElement('option');
      option.value = cn;
      option.textContent = cn;
      cnSelect.appendChild(option);
    });

    cnSelect.value = '';
  }

  function populatePlatonicShapes() {
    platonicSelect.textContent = '';
    addPlaceholder(platonicSelect, '选择');

    PLATONIC.forEach(function (shape) {
      const option = document.createElement('option');
      option.value = shape.key;
      option.textContent = shape.name;
      platonicSelect.appendChild(option);
    });

    platonicSelect.value = '';
  }

  function populateArchimedeanShapes() {
    archimedeanSelect.textContent = '';
    addPlaceholder(archimedeanSelect, '选择');

    ARCHIMEDEAN.forEach(function (shape) {
      const option = document.createElement('option');
      option.value = shape.key;
      option.textContent = shape.name;
      archimedeanSelect.appendChild(option);
    });

    archimedeanSelect.value = '';
  }

  function resetArchimedeanControl() {
    archimedeanSelect.value = '';
  }

  function resetCoordinationControls() {
    cnSelect.value = '';
    coordShapeSelect.textContent = '';
    addPlaceholder(coordShapeSelect, '选择构型');
    coordShapeSelect.dataset.cn = '';
  }

  function populateCoordinationShapes(cn, selectedKey) {
    const shapes = COORDINATION[cn] || [];

    coordShapeSelect.textContent = '';
    addPlaceholder(coordShapeSelect, '选择构型');
    shapes.forEach(function (shape) {
      const option = document.createElement('option');
      option.value = shape.key;
      option.textContent = shape.name;
      coordShapeSelect.appendChild(option);
    });

    coordShapeSelect.dataset.cn = String(cn);

    if (selectedKey) {
      coordShapeSelect.value = selectedKey;
    } else {
      coordShapeSelect.value = '';
    }
  }

  function syncCoordinationControls(shape) {
    const cn = String(shape.cn);

    if (cnSelect.value !== cn) {
      cnSelect.value = cn;
    }

    if (coordShapeSelect.dataset.cn !== cn) {
      populateCoordinationShapes(cn, shape.key);
    } else {
      coordShapeSelect.value = shape.key;
    }
  }

  function selectShape(key) {
    const shape = SHAPES[key];
    if (!shape) {
      return;
    }

    if (state.shapeKey !== key) {
      clearMarks();
    }

    state.shapeKey = key;
    state.yaw = shape.view.yaw;
    state.pitch = shape.view.pitch;

    captionEl.textContent = shape.caption;
    canvas.setAttribute(
      'aria-label',
      shape.caption + '的三维模型，拖动可以旋转'
    );

    platonicRow.classList.toggle(
      'is-active',
      shape.group === 'platonic'
    );
    coordinationRow.classList.toggle(
      'is-active',
      shape.group === 'coordination'
    );
    archimedeanRow.classList.toggle(
      'is-active',
      shape.group === 'archimedean'
    );

    if (shape.group === 'platonic') {
      platonicSelect.value = key;
      resetArchimedeanControl();
      resetCoordinationControls();
    } else if (shape.group === 'archimedean') {
      platonicSelect.value = '';
      resetCoordinationControls();
      archimedeanSelect.value = key;
    } else {
      platonicSelect.value = '';
      resetArchimedeanControl();
      syncCoordinationControls(shape);
    }

    requestDraw();
  }

  function syncToggles() {
    state.showFaces = toggles.faces.checked;
    state.showEdges = toggles.edges.checked;
    state.showVertices = toggles.vertices.checked;
    state.showSpokes = toggles.spokes.checked;
    state.showAxes = toggles.axes.checked;
    state.showBallstick = toggles.ballstick.checked;
    state.faceOpacity = Number(faceOpacityInput.value) / 100;

    faceOpacityValue.textContent = faceOpacityInput.value + '%';
    faceOpacityInput.disabled = !toggles.faces.checked;
    opacityControl.classList.toggle('is-disabled', faceOpacityInput.disabled);
  }

  viewTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      setView(tab.getAttribute('data-view'));
    });

    tab.addEventListener('keydown', function (event) {
      const index = VIEWS.indexOf(activeView);
      let next = null;

      if (event.key === 'ArrowRight') {
        next = (index + 1) % VIEWS.length;
      } else if (event.key === 'ArrowLeft') {
        next = (index - 1 + VIEWS.length) % VIEWS.length;
      } else if (event.key === 'Home') {
        next = 0;
      } else if (event.key === 'End') {
        next = VIEWS.length - 1;
      }

      if (next === null) {
        return;
      }

      event.preventDefault();
      setView(VIEWS[next], true);
    });
  });

  platonicSelect.addEventListener('change', function () {
    if (platonicSelect.value) {
      selectShape(platonicSelect.value);
    }
  });

  cnSelect.addEventListener('change', function () {
    const shapes = COORDINATION[cnSelect.value];
    if (shapes && shapes.length > 0) {
      selectShape(shapes[0].key);
    }
  });

  coordShapeSelect.addEventListener('change', function () {
    if (coordShapeSelect.value) {
      selectShape(coordShapeSelect.value);
    }
  });

  archimedeanSelect.addEventListener('change', function () {
    if (archimedeanSelect.value) {
      selectShape(archimedeanSelect.value);
    }
  });

  Object.keys(toggles).forEach(function (key) {
    toggles[key].addEventListener('change', function () {
      syncToggles();
      requestDraw();
    });
  });

  paletteButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      state.selectedMarkColor = button.getAttribute('data-mark-color');
      updatePalette();
    });
  });

  faceOpacityInput.addEventListener('input', function () {
    syncToggles();
    requestDraw();
  });

  canvas.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    state.dragging = true;
    state.pointerId = event.pointerId;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    state.pointerDownX = event.clientX;
    state.pointerDownY = event.clientY;
    state.pointerMoved = false;

    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('is-dragging');
    event.preventDefault();
  });

  canvas.addEventListener('pointermove', function (event) {
    if (!state.dragging || event.pointerId !== state.pointerId) {
      return;
    }

    if (!state.pointerMoved) {
      const totalX = event.clientX - state.pointerDownX;
      const totalY = event.clientY - state.pointerDownY;
      if (totalX * totalX + totalY * totalY > 9) {
        state.pointerMoved = true;
      }
    }

    const dx = event.clientX - state.lastX;
    const dy = event.clientY - state.lastY;
    state.lastX = event.clientX;
    state.lastY = event.clientY;

    state.yaw -= dx * 0.009;
    state.pitch = Math.max(
      -PITCH_LIMIT,
      Math.min(PITCH_LIMIT, state.pitch - dy * 0.009)
    );

    requestDraw();
    event.preventDefault();
  });

  function endDrag(event) {
    if (state.pointerId !== null && event.pointerId !== state.pointerId) {
      return;
    }

    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    state.dragging = false;
    state.pointerId = null;
    canvas.classList.remove('is-dragging');
  }

  canvas.addEventListener('pointerup', function (event) {
    if (
      state.dragging &&
      !state.pointerMoved &&
      (event.pointerType !== 'mouse' || event.button === 0)
    ) {
      handleCanvasClick(event);
    }
    endDrag(event);
  });
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', function () {
    state.dragging = false;
    state.pointerId = null;
    state.pointerMoved = false;
    canvas.classList.remove('is-dragging');
  });

  window.addEventListener('resize', scheduleResize);

  if (window.ResizeObserver) {
    new ResizeObserver(scheduleResize).observe(canvas.parentElement);
  }

  populatePlatonicShapes();
  populateCoordinationNumbers();
  populateArchimedeanShapes();
  resetCoordinationControls();
  updatePalette();
  syncToggles();
  selectShape('tetrahedron');
  setView('point-group');
  resize();
}());

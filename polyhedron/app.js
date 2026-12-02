(function () {
  'use strict';

  const Polyhedra = window.Polyhedra;
  if (!Polyhedra) {
    return;
  }

  const SHAPES = Polyhedra.SHAPES;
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
  const cnSelect = document.getElementById('cn-select');
  const coordShapeSelect = document.getElementById('coordination-shape-select');
  const archimedeanSelect = document.getElementById('archimedean-select');
  const faceOpacityInput = document.getElementById('face-opacity');
  const faceOpacityValue = document.getElementById('face-opacity-value');
  const opacityControl = document.querySelector('.opacity-control');
  const coordinationRow = document.querySelector('.coordination-row');
  const archimedeanRow = document.querySelector('.archimedean-row');
  const tabs = Array.prototype.slice.call(
    document.querySelectorAll('.tab[data-shape]')
  );

  const toggles = {
    faces: document.getElementById('toggle-faces'),
    edges: document.getElementById('toggle-edges'),
    vertices: document.getElementById('toggle-vertices'),
    spokes: document.getElementById('toggle-spokes'),
    axes: document.getElementById('toggle-axes')
  };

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
    showFaces: true,
    showEdges: true,
    showVertices: true,
    showSpokes: false,
    showAxes: false,
    faceOpacity: 0.75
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

      geometry.faces.forEach(function (face) {
        face.edgeKeys = [];
        for (let i = 0; i < face.indices.length; i++) {
          const a = face.indices[i];
          const b = face.indices[(i + 1) % face.indices.length];
          face.edgeKeys.push(edgeKey(a, b));
        }
      });

      geometry.edgesByKey = edgesByKey;
      geometry.allIndices = geometry.vertices.map(function (_, index) {
        return index;
      });
      geometryCache.set(key, geometry);
    }

    return geometryCache.get(key);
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

    ctx.save();
    ctx.beginPath();
    faces.forEach(function (face) {
      traceFace(face.indices, projected);
    });
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = FACE_COLOR;
    ctx.fill();
    ctx.restore();
  }

  function strokeEdgeKeys(keys, geometry, projected, width) {
    if (keys.size === 0) {
      return;
    }

    ctx.beginPath();
    keys.forEach(function (key) {
      const edge = geometry.edgesByKey.get(key);
      const a = projected[edge.a];
      const b = projected[edge.b];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    });

    ctx.lineWidth = width || EDGE_WIDTH;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = EDGE_COLOR;
    ctx.stroke();
  }

  function strokeAllEdges(geometry, projected) {
    ctx.beginPath();
    geometry.edges.forEach(function (edge) {
      const a = projected[edge.a];
      const b = projected[edge.b];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    });

    ctx.lineWidth = EDGE_WIDTH;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = EDGE_COLOR;
    ctx.stroke();
  }

  function fillVertices(indices, projected, color, radius) {
    if (indices.size === 0) {
      return;
    }

    ctx.beginPath();
    indices.forEach(function (index) {
      const point = projected[index];
      ctx.moveTo(point.x + radius, point.y);
      ctx.arc(point.x, point.y, radius, 0, TAU);
    });
    ctx.fillStyle = color;
    ctx.fill();
  }

  function fillAllVertices(projected, color, radius) {
    ctx.beginPath();
    projected.forEach(function (point) {
      ctx.moveTo(point.x + radius, point.y);
      ctx.arc(point.x, point.y, radius, 0, TAU);
    });
    ctx.fillStyle = color;
    ctx.fill();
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

  function draw() {
    const geometry = getGeometry(state.shapeKey);
    const rotated = geometry.vertices.map(function (point) {
      return rotatePoint(point, state.yaw, state.pitch);
    });
    const projected = rotated.map(project);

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
        strokeAllEdges(geometry, projected);
      }
      if (state.showVertices) {
        fillAllVertices(projected, VERTEX_COLOR, VERTEX_RADIUS);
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
        strokeEdgeKeys(backEdges, geometry, projected, BACK_EDGE_WIDTH);
      }
      if (state.showVertices) {
        fillVertices(
          backVertices,
          projected,
          VERTEX_COLOR,
          BACK_VERTEX_RADIUS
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
      strokeEdgeKeys(frontEdges, geometry, projected, EDGE_WIDTH);
    }

    if (state.showVertices) {
      fillVertices(
        frontVertices,
        projected,
        VERTEX_COLOR,
        VERTEX_RADIUS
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

  function setActiveTab(key) {
    tabs.forEach(function (tab) {
      const active = tab.getAttribute('data-shape') === key;
      tab.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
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

  function populateArchimedeanShapes() {
    archimedeanSelect.textContent = '';
    addPlaceholder(archimedeanSelect, '选择构型');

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

    state.shapeKey = key;
    state.yaw = shape.view.yaw;
    state.pitch = shape.view.pitch;

    captionEl.textContent = shape.caption;
    canvas.setAttribute(
      'aria-label',
      shape.caption + '的三维模型，拖动可以旋转'
    );

    setActiveTab(key);
    coordinationRow.classList.toggle(
      'is-active',
      shape.group === 'coordination'
    );
    archimedeanRow.classList.toggle(
      'is-active',
      shape.group === 'archimedean'
    );

    if (shape.group === 'platonic') {
      resetArchimedeanControl();
      resetCoordinationControls();
    } else if (shape.group === 'archimedean') {
      resetCoordinationControls();
      archimedeanSelect.value = key;
    } else {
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
    state.faceOpacity = Number(faceOpacityInput.value) / 100;

    faceOpacityValue.textContent = faceOpacityInput.value + '%';
    faceOpacityInput.disabled = !toggles.faces.checked;
    opacityControl.classList.toggle('is-disabled', faceOpacityInput.disabled);
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      selectShape(tab.getAttribute('data-shape'));
    });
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

    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('is-dragging');
    event.preventDefault();
  });

  canvas.addEventListener('pointermove', function (event) {
    if (!state.dragging || event.pointerId !== state.pointerId) {
      return;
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

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', function () {
    state.dragging = false;
    state.pointerId = null;
    canvas.classList.remove('is-dragging');
  });

  window.addEventListener('resize', scheduleResize);

  if (window.ResizeObserver) {
    new ResizeObserver(scheduleResize).observe(canvas.parentElement);
  }

  populateCoordinationNumbers();
  populateArchimedeanShapes();
  resetCoordinationControls();
  syncToggles();
  selectShape('tetrahedron');
  resize();
}());

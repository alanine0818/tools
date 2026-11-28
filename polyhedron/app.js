(function () {
  'use strict';

  const Polyhedra = window.Polyhedra;
  if (!Polyhedra) {
    return;
  }

  const SHAPES = Polyhedra.SHAPES;
  const COORDINATION = Polyhedra.COORDINATION;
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
  const faceOpacityInput = document.getElementById('face-opacity');
  const faceOpacityValue = document.getElementById('face-opacity-value');
  const opacityControl = document.querySelector('.opacity-control');
  const coordinationRow = document.querySelector('.coordination-row');
  const tabs = Array.prototype.slice.call(
    document.querySelectorAll('.tab[data-shape]')
  );

  const toggles = {
    faces: document.getElementById('toggle-faces'),
    edges: document.getElementById('toggle-edges'),
    vertices: document.getElementById('toggle-vertices'),
    spokes: document.getElementById('toggle-spokes')
  };

  const TAU = Math.PI * 2;
  const CAMERA_DISTANCE = 3.6;
  const VERTICAL_FOV = (38 * Math.PI) / 180;
  const FOCAL_LENGTH = 1 / Math.tan(VERTICAL_FOV / 2);
  const FACE_COLOR = '#c9c9c9';
  const EDGE_COLOR = '#202122';
  const SPOKE_COLOR = 'rgba(32, 33, 34, 0.52)';
  const VERTEX_COLOR = '#000000';
  const EDGE_WIDTH = 1.2;
  const VERTEX_RADIUS = 2.2;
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
      geometryCache.set(key, geometry);
    }

    return geometryCache.get(key);
  }

  function rotatePoint(point, yaw, pitch) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const x = point.x * cy + point.z * sy;
    const z = -point.x * sy + point.z * cy;

    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    return {
      x: x,
      y: point.y * cp - z * sp,
      z: point.y * sp + z * cp
    };
  }

  function project(point) {
    const depth = Math.max(CAMERA_DISTANCE - point.z, 0.01);
    const scale = (FOCAL_LENGTH * state.height) / 2;

    return {
      x: state.width / 2 + (scale * point.x) / depth,
      y: state.height / 2 - (scale * point.y) / depth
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

  function draw() {
    const geometry = getGeometry(state.shapeKey);
    const rotated = geometry.vertices.map(function (point) {
      return rotatePoint(point, state.yaw, state.pitch);
    });
    const projected = rotated.map(project);

    const frontFaces = [];
    const visibleVertices = new Set();
    const visibleEdges = new Set();

    geometry.faces.forEach(function (face) {
      const center = rotatePoint(face.center, state.yaw, state.pitch);
      const normal = rotatePoint(face.normal, state.yaw, state.pitch);
      const facing =
        normal.x * -center.x +
        normal.y * -center.y +
        normal.z * (CAMERA_DISTANCE - center.z);

      if (facing <= 0) {
        return;
      }

      frontFaces.push(face);
      face.indices.forEach(function (index) {
        visibleVertices.add(index);
      });
      face.edgeKeys.forEach(function (key) {
        visibleEdges.add(key);
      });
    });

    ctx.clearRect(0, 0, state.width, state.height);

    if (state.showFaces && frontFaces.length > 0) {
      ctx.save();
      ctx.beginPath();
      frontFaces.forEach(function (face) {
        traceFace(face.indices, projected);
      });
      ctx.globalAlpha = state.faceOpacity;
      ctx.fillStyle = FACE_COLOR;
      ctx.fill();
      ctx.restore();
    }

    if (state.showSpokes) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(state.width / 2, state.height / 2);

      if (state.showFaces) {
        visibleVertices.forEach(function (index) {
          const point = projected[index];
          ctx.moveTo(state.width / 2, state.height / 2);
          ctx.lineTo(point.x, point.y);
        });
      } else {
        geometry.vertices.forEach(function (vertex, index) {
          const point = projected[index];
          ctx.moveTo(state.width / 2, state.height / 2);
          ctx.lineTo(point.x, point.y);
        });
      }

      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = SPOKE_COLOR;
      ctx.stroke();
      ctx.restore();
    }

    if (state.showEdges) {
      ctx.beginPath();

      if (state.showFaces) {
        visibleEdges.forEach(function (key) {
          const edge = geometry.edgesByKey.get(key);
          const a = projected[edge.a];
          const b = projected[edge.b];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        });
      } else {
        geometry.edges.forEach(function (edge) {
          const a = projected[edge.a];
          const b = projected[edge.b];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        });
      }

      ctx.lineWidth = EDGE_WIDTH;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = EDGE_COLOR;
      ctx.stroke();
    }

    if (state.showVertices) {
      ctx.beginPath();

      if (state.showFaces) {
        visibleVertices.forEach(function (index) {
          const point = projected[index];
          ctx.moveTo(point.x + VERTEX_RADIUS, point.y);
          ctx.arc(point.x, point.y, VERTEX_RADIUS, 0, TAU);
        });
      } else {
        projected.forEach(function (point) {
          ctx.moveTo(point.x + VERTEX_RADIUS, point.y);
          ctx.arc(point.x, point.y, VERTEX_RADIUS, 0, TAU);
        });
      }

      ctx.fillStyle = VERTEX_COLOR;
      ctx.fill();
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

  function populateCoordinationNumbers() {
    cnSelect.textContent = '';

    Object.keys(COORDINATION).forEach(function (cn) {
      const option = document.createElement('option');
      option.value = cn;
      option.textContent = cn;
      cnSelect.appendChild(option);
    });
  }

  function populateCoordinationShapes(cn, selectedKey) {
    const shapes = COORDINATION[cn] || [];

    coordShapeSelect.textContent = '';
    shapes.forEach(function (shape) {
      const option = document.createElement('option');
      option.value = shape.key;
      option.textContent = shape.name;
      coordShapeSelect.appendChild(option);
    });

    coordShapeSelect.dataset.cn = String(cn);

    if (selectedKey) {
      coordShapeSelect.value = selectedKey;
    } else if (coordShapeSelect.options.length > 0) {
      coordShapeSelect.selectedIndex = 0;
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

    if (shape.group === 'coordination') {
      syncCoordinationControls(shape);
    }

    requestDraw();
  }

  function syncToggles() {
    state.showFaces = toggles.faces.checked;
    state.showEdges = toggles.edges.checked;
    state.showVertices = toggles.vertices.checked;
    state.showSpokes = toggles.spokes.checked;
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

    state.yaw += dx * 0.009;
    state.pitch = Math.max(
      -PITCH_LIMIT,
      Math.min(PITCH_LIMIT, state.pitch + dy * 0.009)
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
  populateCoordinationShapes('4', COORDINATION[4][0].key);
  syncToggles();
  selectShape('tetrahedron');
  resize();
}());

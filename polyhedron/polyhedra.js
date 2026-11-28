(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const PHI = (1 + Math.sqrt(5)) / 2;
  const INV_PHI = 1 / PHI;

  function vec(x, y, z) {
    return { x: x, y: y, z: z };
  }

  function sub(a, b) {
    return vec(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  function mul(a, s) {
    return vec(a.x * s, a.y * s, a.z * s);
  }

  function dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function cross(a, b) {
    return vec(
      a.y * b.z - a.z * b.y,
      a.z * b.x - a.x * b.z,
      a.x * b.y - a.y * b.x
    );
  }

  function length(a) {
    return Math.sqrt(dot(a, a));
  }

  function unit(a) {
    const l = length(a);
    return l > 0 ? mul(a, 1 / l) : vec(0, 0, 0);
  }

  function average(points, indices) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = 0; i < indices.length; i++) {
      const p = points[indices[i]];
      x += p.x;
      y += p.y;
      z += p.z;
    }
    const n = indices.length;
    return vec(x / n, y / n, z / n);
  }

  function orderFace(indices, points, center, normal) {
    const u = unit(sub(points[indices[0]], center));
    const v = cross(normal, u);

    return indices.slice().sort(function (p, q) {
      const dp = sub(points[p], center);
      const dq = sub(points[q], center);
      const ap = Math.atan2(dot(dp, v), dot(dp, u));
      const aq = Math.atan2(dot(dq, v), dot(dq, u));
      return ap - aq;
    });
  }

  function makeEdges(faces) {
    const edgeMap = new Map();

    faces.forEach(function (face, faceIndex) {
      const indices = face.indices;
      for (let i = 0; i < indices.length; i++) {
        const a = indices[i];
        const b = indices[(i + 1) % indices.length];
        const key = Math.min(a, b) + ':' + Math.max(a, b);

        if (!edgeMap.has(key)) {
          edgeMap.set(key, {
            a: Math.min(a, b),
            b: Math.max(a, b),
            faces: []
          });
        }
        edgeMap.get(key).faces.push(faceIndex);
      }
    });

    return Array.from(edgeMap.values());
  }

  function flatNormal(vertices) {
    const a = vertices[0];
    let normal = null;

    for (let i = 1; i < vertices.length - 1 && !normal; i++) {
      for (let j = i + 1; j < vertices.length; j++) {
        const candidate = cross(sub(vertices[i], a), sub(vertices[j], a));
        if (length(candidate) > 1e-9) {
          normal = unit(candidate);
          break;
        }
      }
    }

    if (!normal) {
      return null;
    }

    const planeOffset = dot(normal, a);
    for (let i = 1; i < vertices.length; i++) {
      if (Math.abs(dot(normal, vertices[i]) - planeOffset) > 1e-6) {
        return null;
      }
    }

    return normal;
  }

  function buildFlat(vertices, normal) {
    const allIndices = vertices.map(function (_, index) {
      return index;
    });
    const center = average(vertices, allIndices);
    const indices = orderFace(allIndices, vertices, center, normal);

    const front = {
      indices: indices,
      center: center,
      normal: normal
    };
    const back = {
      indices: indices.slice().reverse(),
      center: center,
      normal: mul(normal, -1)
    };
    const faces = [front, back];

    return {
      vertices: vertices,
      faces: faces,
      edges: makeEdges(faces),
      flat: true
    };
  }

  /*
   * Build the faces and edges of the convex hull of a small point set.
   * Every polyhedron here is convex, so testing each candidate plane from
   * three vertices is both exact enough and comfortably fast.
   */
  function buildPolyhedron(rawVertices) {
    let vertices = rawVertices.map(function (p) {
      return vec(p[0], p[1], p[2]);
    });

    const radius = Math.max.apply(null, vertices.map(length));
    vertices = vertices.map(function (p) {
      return mul(p, 1 / radius);
    });

    const planar = flatNormal(vertices);
    if (planar) {
      return buildFlat(vertices, planar);
    }

    const n = vertices.length;
    const EPS = 1e-6;
    const found = new Map();

    for (let i = 0; i < n - 2; i++) {
      for (let j = i + 1; j < n - 1; j++) {
        for (let k = j + 1; k < n; k++) {
          const a = vertices[i];
          const b = vertices[j];
          const c = vertices[k];
          let normal = cross(sub(b, a), sub(c, a));

          if (length(normal) < 1e-9) {
            continue;
          }
          normal = unit(normal);
          const planeOffset = dot(normal, a);

          let above = false;
          let below = false;
          for (let p = 0; p < n; p++) {
            const side = dot(normal, vertices[p]) - planeOffset;
            if (side > EPS) {
              above = true;
            } else if (side < -EPS) {
              below = true;
            }
            if (above && below) {
              break;
            }
          }

          if (above && below) {
            continue;
          }

          const indices = [];
          for (let p = 0; p < n; p++) {
            if (Math.abs(dot(normal, vertices[p]) - planeOffset) <= EPS) {
              indices.push(p);
            }
          }

          if (indices.length < 3) {
            continue;
          }

          let center = average(vertices, indices);
          if (dot(normal, center) < 0) {
            normal = mul(normal, -1);
          }

          const ordered = orderFace(indices, vertices, center, normal);
          const key = ordered.slice().sort(function (p, q) {
            return p - q;
          }).join(',');

          if (found.has(key)) {
            continue;
          }

          center = average(vertices, ordered);
          found.set(key, {
            indices: ordered,
            center: center,
            normal: normal
          });
        }
      }
    }

    const faces = Array.from(found.values());

    return {
      vertices: vertices,
      faces: faces,
      edges: makeEdges(faces),
      flat: false
    };
  }

  function ring(count, radius, y, phase) {
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = phase + (TAU * i) / count;
      points.push([
        Math.cos(angle) * radius,
        y,
        Math.sin(angle) * radius
      ]);
    }
    return points;
  }

  function prism(count, radius, halfHeight, phase) {
    return ring(count, radius, -halfHeight, phase).concat(
      ring(count, radius, halfHeight, phase)
    );
  }

  function antiprism(count, radius, halfHeight, phase) {
    return ring(count, radius, -halfHeight, phase).concat(
      ring(count, radius, halfHeight, phase + Math.PI / count)
    );
  }

  function pyramid(count, radius, baseY, apexY, phase) {
    return ring(count, radius, baseY, phase).concat([
      [0, apexY, 0]
    ]);
  }

  function bipyramid(count, radius, apexY, phase) {
    return ring(count, radius, 0, phase).concat([
      [0, apexY, 0],
      [0, -apexY, 0]
    ]);
  }

  function capSelectedFaces(base, faces, height) {
    const vertices = base.vertices.map(function (point) {
      return [point.x, point.y, point.z];
    });

    faces.forEach(function (face) {
      vertices.push([
        face.center.x + face.normal.x * height,
        face.center.y + face.normal.y * height,
        face.center.z + face.normal.z * height
      ]);
    });

    return vertices;
  }

  function capFaces(baseVertices, predicate, height, limit) {
    const base = buildPolyhedron(baseVertices);
    let faces = base.faces.filter(predicate);

    if (limit !== undefined) {
      faces = faces.slice(0, limit);
    }

    return capSelectedFaces(base, faces, height);
  }

  function mostOppositeFacePair(base) {
    let best = null;

    for (let i = 0; i < base.faces.length; i++) {
      for (let j = i + 1; j < base.faces.length; j++) {
        const a = base.faces[i].normal;
        const b = base.faces[j].normal;
        const alignment = dot(a, b);

        if (!best || alignment < best.alignment) {
          best = {
            alignment: alignment,
            faces: [base.faces[i], base.faces[j]]
          };
        }
      }
    }

    return best.faces;
  }

  // The five Platonic solids.
  const tetrahedron = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1]
  ];

  const cube = [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
  ];

  const octahedron = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1]
  ];

  const dodecahedron = (function () {
    const points = [];
    [-1, 1].forEach(function (x) {
      [-1, 1].forEach(function (y) {
        [-1, 1].forEach(function (z) {
          points.push([x, y, z]);
        });
      });
    });
    [-1, 1].forEach(function (y) {
      [-1, 1].forEach(function (z) {
        points.push([0, y * INV_PHI, z * PHI]);
      });
    });
    [-1, 1].forEach(function (x) {
      [-1, 1].forEach(function (y) {
        points.push([x * INV_PHI, y * PHI, 0]);
      });
    });
    [-1, 1].forEach(function (x) {
      [-1, 1].forEach(function (z) {
        points.push([x * PHI, 0, z * INV_PHI]);
      });
    });
    return points;
  }());

  const icosahedron = (function () {
    const points = [];
    [-1, 1].forEach(function (y) {
      [-1, 1].forEach(function (z) {
        points.push([0, y, z * PHI]);
      });
    });
    [-1, 1].forEach(function (x) {
      [-1, 1].forEach(function (y) {
        points.push([x, y * PHI, 0]);
      });
    });
    [-1, 1].forEach(function (x) {
      [-1, 1].forEach(function (z) {
        points.push([x * PHI, 0, z]);
      });
    });
    return points;
  }());

  const squarePlanar = [
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, 0, -1]
  ];

  const squarePyramid = pyramid(4, 1, -0.55, 1.15, Math.PI / 4);

  const trigonalPrism = prism(3, 1, 0.80, 0);

  const pentagonalPyramid = pyramid(5, 1, -0.35, 1.25, 0);

  const cappedOctahedron = capFaces(octahedron, function (face) {
    return face.center.x > 0.1 &&
      face.center.y > 0.1 &&
      face.center.z > 0.1;
  }, 0.65);

  const cappedTrigonalPrism = capFaces(trigonalPrism, function (face) {
    return face.indices.length === 4 && face.normal.x > 0.1;
  }, 0.60, 1);

  const bicappedTrigonalPrism = capFaces(trigonalPrism, function (face) {
    return face.indices.length === 4 && face.normal.x > 0.1;
  }, 0.60);

  const tricappedTrigonalPrism = capFaces(trigonalPrism, function (face) {
    return face.indices.length === 4;
  }, 0.60);

  const squareAntiprism = antiprism(4, 1, 0.60, 0);

  const triangularDodecahedron = [
    [0, 1.567861848465127, 1],
    [0, 1.567861848465127, -1],
    [1.289168546448310, 0.411123131706519, 0],
    [-1.289168546448310, 0.411123131706519, 0],
    [0, -0.411123131706519, 1.289168546448310],
    [0, -0.411123131706519, -1.289168546448310],
    [1, -1.567861848465127, 0],
    [-1, -1.567861848465127, 0]
  ];

  const hexagonalBipyramid = bipyramid(6, 1, 1.20, 0);

  const cappedSquareAntiprism = capFaces(squareAntiprism, function (face) {
    return face.indices.length === 4;
  }, 0.65, 1);

  const cappedCube = capFaces(cube, function (face) {
    return face.normal.y > 0.5;
  }, 0.70, 1);

  const heptagonalBipyramid = bipyramid(7, 1, 1.20, 0);

  const bicappedDodecahedron = (function () {
    const snub = buildPolyhedron(triangularDodecahedron);
    return capSelectedFaces(snub, mostOppositeFacePair(snub), 0.55);
  }());

  const pentagonalPrism = prism(5, 1, 0.70, 0);

  const pentagonalAntiprism = antiprism(5, 1, 0.55, 0);

  const monocappedPentagonalPrism = capFaces(pentagonalPrism, function (face) {
    return face.indices.length === 4;
  }, 0.60, 1);

  const monocappedPentagonalAntiprism = capFaces(
    pentagonalAntiprism,
    function (face) {
      return face.indices.length === 5;
    },
    0.65,
    1
  );

  const pentacappedTrigonalPrism = capFaces(trigonalPrism, function () {
    return true;
  }, 0.60);

  const cuboctahedron = [
    [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],
    [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
    [0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1]
  ];

  const anticuboctahedron = [
    [0, 3, 3],
    [3, 0, 3],
    [3, 3, 0],
    [0, 3, -3],
    [3, 0, -3],
    [3, -3, 0],
    [0, -3, 3],
    [-3, 0, 3],
    [-3, 3, 0],
    [-4, -1, -1],
    [-1, -4, -1],
    [-1, -1, -4]
  ];

  function platonic(key, name, caption, vertices, view) {
    return {
      key: key,
      group: 'platonic',
      name: name,
      caption: caption,
      view: view,
      vertices: vertices
    };
  }

  function coordination(cn, key, name, vertices, view) {
    return {
      key: 'cn' + cn + '-' + key,
      cn: cn,
      group: 'coordination',
      name: name,
      caption: name + ' · CN ' + cn,
      view: view,
      vertices: vertices
    };
  }

  const PLATONIC = [
    platonic(
      'tetrahedron',
      '正四面体',
      '正四面体',
      tetrahedron,
      { yaw: 2.30, pitch: 0.35 }
    ),
    platonic(
      'cube',
      '正六面体',
      '正六面体（立方体）',
      cube,
      { yaw: 0.68, pitch: 0.32 }
    ),
    platonic(
      'octahedron',
      '正八面体',
      '正八面体',
      octahedron,
      { yaw: 0.48, pitch: 0.28 }
    ),
    platonic(
      'dodecahedron',
      '正十二面体',
      '正十二面体',
      dodecahedron,
      { yaw: 0.48, pitch: 0.28 }
    ),
    platonic(
      'icosahedron',
      '正二十面体',
      '正二十面体',
      icosahedron,
      { yaw: 0.36, pitch: 0.22 }
    )
  ];

  const COORDINATION = {
    4: [
      coordination(4, 'tetrahedron', '正四面体', tetrahedron,
        { yaw: 2.30, pitch: 0.35 }),
      coordination(4, 'square-planar', '平面正方形', squarePlanar,
        { yaw: 0.35, pitch: 0.95 })
    ],
    5: [
      coordination(5, 'trigonal-bipyramid', '三角双锥',
        bipyramid(3, 1, 1.28, 0), { yaw: 0.50, pitch: 0.24 }),
      coordination(5, 'square-pyramid', '四方锥',
        squarePyramid, { yaw: 0.50, pitch: 0.30 })
    ],
    6: [
      coordination(6, 'octahedron', '正八面体', octahedron,
        { yaw: 0.48, pitch: 0.28 }),
      coordination(6, 'trigonal-prism', '三棱柱', trigonalPrism,
        { yaw: 0.55, pitch: 0.28 }),
      coordination(6, 'pentagonal-pyramid', '五角锥', pentagonalPyramid,
        { yaw: 0.45, pitch: 0.28 })
    ],
    7: [
      coordination(7, 'pentagonal-bipyramid', '五角双锥',
        bipyramid(5, 1, 1.22, 0), { yaw: 0.50, pitch: 0.25 }),
      coordination(7, 'capped-octahedron', '单帽八面体',
        cappedOctahedron, { yaw: 0.55, pitch: 0.28 }),
      coordination(7, 'capped-trigonal-prism', '单帽三棱柱',
        cappedTrigonalPrism, { yaw: 0.55, pitch: 0.30 })
    ],
    8: [
      coordination(8, 'square-antiprism', '四方反棱柱',
        squareAntiprism, { yaw: 0.20, pitch: 0.40 }),
      coordination(8, 'cube', '立方体', cube,
        { yaw: 0.68, pitch: 0.32 }),
      coordination(8, 'triangular-dodecahedron', '三角十二面体',
        triangularDodecahedron, { yaw: 0.40, pitch: 0.25 }),
      coordination(8, 'bicapped-trigonal-prism', '双帽三棱柱',
        bicappedTrigonalPrism, { yaw: 0.50, pitch: 0.40 }),
      coordination(8, 'hexagonal-bipyramid', '六角双锥',
        hexagonalBipyramid, { yaw: 0.35, pitch: 0.20 })
    ],
    9: [
      coordination(9, 'tricapped-trigonal-prism', '三帽三棱柱',
        tricappedTrigonalPrism, { yaw: 1.00, pitch: 0.50 }),
      coordination(9, 'capped-square-antiprism', '单帽四方反棱柱',
        cappedSquareAntiprism, { yaw: 0.20, pitch: 0.40 }),
      coordination(9, 'capped-cube', '单帽立方体',
        cappedCube, { yaw: 0.60, pitch: 0.32 }),
      coordination(9, 'heptagonal-bipyramid', '七角双锥',
        heptagonalBipyramid, { yaw: 0.35, pitch: 0.22 })
    ],
    10: [
      coordination(10, 'bicapped-square-antiprism', '双帽四方反棱柱',
        capFaces(squareAntiprism, function (face) {
          return face.indices.length === 4;
        }, 0.70), { yaw: 0.10, pitch: 0.40 }),
      coordination(10, 'bicapped-dodecahedron', '双帽十二面体',
        bicappedDodecahedron, { yaw: 0.40, pitch: 0.30 }),
      coordination(10, 'pentagonal-prism', '五角棱柱',
        pentagonalPrism, { yaw: 0.45, pitch: 0.30 }),
      coordination(10, 'pentagonal-antiprism', '五角反棱柱',
        pentagonalAntiprism, { yaw: 0.45, pitch: 0.30 })
    ],
    11: [
      coordination(11, 'monocapped-pentagonal-prism', '单帽五角棱柱',
        monocappedPentagonalPrism, { yaw: 4.00, pitch: 0.50 }),
      coordination(11, 'monocapped-pentagonal-antiprism', '单帽五角反棱柱',
        monocappedPentagonalAntiprism, { yaw: 0.40, pitch: 0.40 }),
      coordination(11, 'pentacapped-trigonal-prism', '五帽三棱柱',
        pentacappedTrigonalPrism, { yaw: 0.50, pitch: 0.30 })
    ],
    12: [
      coordination(12, 'icosahedron', '正二十面体', icosahedron,
        { yaw: 0.36, pitch: 0.22 }),
      coordination(12, 'cuboctahedron', '立方八面体',
        cuboctahedron, { yaw: 0.65, pitch: 0.30 }),
      coordination(12, 'anticuboctahedron', '反立方八面体',
        anticuboctahedron, { yaw: 0.45, pitch: 0.30 })
    ]
  };

  const SHAPES = {};

  PLATONIC.forEach(function (shape) {
    SHAPES[shape.key] = shape;
  });

  Object.keys(COORDINATION).forEach(function (cn) {
    COORDINATION[cn].forEach(function (shape) {
      SHAPES[shape.key] = shape;
    });
  });

  root.Polyhedra = {
    PLATONIC: PLATONIC,
    COORDINATION: COORDINATION,
    SHAPES: SHAPES,
    buildPolyhedron: buildPolyhedron
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));

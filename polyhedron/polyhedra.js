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
    const interior = average(
      vertices,
      vertices.map(function (_, index) {
        return index;
      })
    );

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
          if (dot(normal, sub(center, interior)) < 0) {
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

  function normalizeIndividual(vertices) {
    return vertices.map(function (point) {
      const r = Math.hypot(point[0], point[1], point[2]);
      return [point[0] / r, point[1] / r, point[2] / r];
    });
  }

  function rotateAroundAxis(point, axis, angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const crossValue = cross(axis, vec(point[0], point[1], point[2]));
    const projection = dot(axis, vec(point[0], point[1], point[2]));

    return [
      point[0] * cos + crossValue.x * sin +
        axis.x * projection * (1 - cos),
      point[1] * cos + crossValue.y * sin +
        axis.y * projection * (1 - cos),
      point[2] * cos + crossValue.z * sin +
        axis.z * projection * (1 - cos)
    ];
  }

  function alignAxisToZ(vertices, sourceAxis) {
    const axis = unit(sourceAxis);
    const target = vec(0, 0, 1);
    const alignment = Math.max(-1, Math.min(1, dot(axis, target)));

    if (alignment > 1 - 1e-10) {
      return vertices;
    }

    let rotationAxis;
    let angle;

    if (alignment < -1 + 1e-10) {
      rotationAxis = vec(1, 0, 0);
      angle = Math.PI;
    } else {
      rotationAxis = unit(cross(axis, target));
      angle = Math.acos(alignment);
    }

    return vertices.map(function (point) {
      return rotateAroundAxis(point, rotationAxis, angle);
    });
  }

  function isSymmetryAxis(points, axis, order) {
    const angle = TAU / order;
    const tolerance = 2e-4;

    for (let i = 0; i < points.length; i++) {
      const rotated = rotateAroundAxis(
        [points[i].x, points[i].y, points[i].z],
        axis,
        angle
      );
      let matched = false;

      for (let j = 0; j < points.length; j++) {
        const dx = rotated[0] - points[j].x;
        const dy = rotated[1] - points[j].y;
        const dz = rotated[2] - points[j].z;

        if (dx * dx + dy * dy + dz * dz < tolerance * tolerance) {
          matched = true;
          break;
        }
      }

      if (!matched) {
        return false;
      }
    }

    return true;
  }

  /*
   * Find the highest-order proper rotation axis of a small vertex set.
   * Candidate axes pass through a vertex, a face center, an edge midpoint,
   * or a face normal (needed for planar figures).
   */
  function findPrincipalAxis(vertices) {
    const base = buildPolyhedron(vertices);
    const points = base.vertices;
    const candidates = [];

    function addCandidate(x, y, z) {
      const candidate = unit(vec(x, y, z));
      if (length(candidate) < 1e-8) {
        return;
      }

      for (let i = 0; i < candidates.length; i++) {
        if (Math.abs(dot(candidate, candidates[i])) > 1 - 1e-6) {
          return;
        }
      }
      candidates.push(candidate);
    }

    points.forEach(function (point) {
      addCandidate(point.x, point.y, point.z);
    });

    base.faces.forEach(function (face) {
      addCandidate(face.center.x, face.center.y, face.center.z);
      addCandidate(face.normal.x, face.normal.y, face.normal.z);
    });

    base.edges.forEach(function (edge) {
      const a = points[edge.a];
      const b = points[edge.b];
      addCandidate(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        (a.z + b.z) / 2
      );
    });

    for (let order = 12; order >= 2; order--) {
      for (let i = 0; i < candidates.length; i++) {
        if (isSymmetryAxis(points, candidates[i], order)) {
          return candidates[i];
        }
      }
    }

    return vec(0, 0, 1);
  }

  function findHighSymmetryAxis(vertices, candidateAxes) {
    const points = buildPolyhedron(vertices).vertices;

    for (let order = 5; order >= 2; order--) {
      for (let i = 0; i < candidateAxes.length; i++) {
        const candidate = candidateAxes[i];
        const axis = unit(vec(candidate[0], candidate[1], candidate[2]));

        if (isSymmetryAxis(points, axis, order)) {
          return axis;
        }
      }
    }

    return vec(0, 0, 1);
  }

  function ring(count, radius, y, phase) {  //在Y = y的平面上创建分布于半径为r的圆上的count个顶点
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = phase + (TAU * i) / count;  //初相位phase
      points.push([
        Math.cos(angle) * radius,
        y,
        Math.sin(angle) * radius
      ]);
    }
    return points;
  }

  function prism(count, radius, halfHeight, phase) {  //棱柱
    return ring(count, radius, -halfHeight, phase).concat(
      ring(count, radius, halfHeight, phase)
    );
  }

  function antiprism(count, radius, halfHeight, phase) {  //反棱柱
    return ring(count, radius, -halfHeight, phase).concat(
      ring(count, radius, halfHeight, phase + Math.PI / count)
    );
  }

  function pyramid(count, radius, baseY, apexY, phase) {  //棱锥
    return ring(count, radius, baseY, phase).concat([
      [0, apexY, 0]
    ]);
  }
  
  function bipyramid(count, radius, apexY, phase) {  //双锥
    return ring(count, radius, 0, phase).concat([
      [0, apexY, 0],
      [0, -apexY, 0]
    ]);
  }

  function capSelectedFaces(base, faces, height) {  //在此处加帽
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

  function pointKey(point) {
    return point.map(function (value) {
      return Math.round(value * 1e9) / 1e9;
    }).join(',');
  }

  function uniquePoints(points) {
    const seen = new Set();
    const out = [];

    points.forEach(function (point) {
      const key = pointKey(point);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(point);
      }
    });

    return out;
  }

  function permutations3(values) {
    const candidates = [
      [values[0], values[1], values[2]],
      [values[0], values[2], values[1]],
      [values[1], values[0], values[2]],
      [values[1], values[2], values[0]],
      [values[2], values[0], values[1]],
      [values[2], values[1], values[0]]
    ];

    return uniquePoints(candidates);
  }

  function evenPermutations3(values) {
    return [
      [values[0], values[1], values[2]],
      [values[1], values[2], values[0]],
      [values[2], values[0], values[1]]
    ];
  }

  const ALL_SIGNS = [
    [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
    [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]
  ];

  const EVEN_SIGNS = [
    [1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]
  ];

  function signedSet(permutations, signs) {
    const points = [];

    permutations.forEach(function (permutation) {
      signs.forEach(function (signsForPoint) {
        points.push([
          permutation[0] * signsForPoint[0],
          permutation[1] * signsForPoint[1],
          permutation[2] * signsForPoint[2]
        ]);
      });
    });

    return uniquePoints(points);
  }

  function truncateSolid(baseVertices, fraction) {
    const base = buildPolyhedron(baseVertices);
    const points = [];

    base.edges.forEach(function (edge) {
      const a = base.vertices[edge.a];
      const b = base.vertices[edge.b];

      points.push([
        a.x + (b.x - a.x) * fraction,
        a.y + (b.y - a.y) * fraction,
        a.z + (b.z - a.z) * fraction
      ]);
      points.push([
        a.x + (b.x - a.x) * (1 - fraction),
        a.y + (b.y - a.y) * (1 - fraction),
        a.z + (b.z - a.z) * (1 - fraction)
      ]);
    });

    return uniquePoints(points);
  }

  function edgeMidpoints(baseVertices) {
    const base = buildPolyhedron(baseVertices);

    return base.edges.map(function (edge) {
      const a = base.vertices[edge.a];
      const b = base.vertices[edge.b];

      return [
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        (a.z + b.z) / 2
      ];
    });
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

  const squarePyramid = pyramid(4, 1, 0, 1, Math.PI / 4);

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

  // The thirteen Archimedean solids.
  const ARCH_AXIS_CANDIDATES = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 1],
    [1, 1, -1],
    [1, -1, 1],
    [-1, 1, 1]
  ].concat(
    signedSet(permutations3([0, 1, PHI]), ALL_SIGNS)
  );

  const archTruncatedTetrahedron = truncateSolid(tetrahedron, 1 / 3);

  const archCuboctahedron = edgeMidpoints(cube);

  const archTruncatedCube = truncateSolid(cube, 1 - Math.SQRT1_2);

  const archTruncatedOctahedron = truncateSolid(octahedron, 1 / 3);

  const archRhombicuboctahedron = signedSet(
    permutations3([1, 1, 1 + Math.SQRT2]),
    ALL_SIGNS
  );

  const archTruncatedCuboctahedron = signedSet(
    permutations3([1, 1 + Math.SQRT2, 1 + 2 * Math.SQRT2]),
    ALL_SIGNS
  );

  const archSnubCube = uniquePoints(
    signedSet(
      evenPermutations3([
        0.675507947627505,
        1.242452821113171,
        -2.285227017851924
      ]),
      EVEN_SIGNS
    ).concat(
      signedSet(
        evenPermutations3([
          0.675507947627505,
          2.285227017851924,
          1.242452821113171
        ]),
        EVEN_SIGNS
      )
    )
  );

  const archIcosidodecahedron = edgeMidpoints(icosahedron);

  const archTruncatedDodecahedron = truncateSolid(
    dodecahedron,
    1 / (2 + PHI)
  );

  const archTruncatedIcosahedron = truncateSolid(icosahedron, 1 / 3);

  const archRhombicosidodecahedron = uniquePoints(
    signedSet(
      permutations3([1, 1, PHI * PHI * PHI]),
      ALL_SIGNS
    ).concat(
      signedSet(
        evenPermutations3([0, PHI * Math.sqrt(5), PHI * PHI]),
        ALL_SIGNS
      ),
      signedSet(
        evenPermutations3([PHI, PHI * PHI, 2 * PHI]),
        ALL_SIGNS
      )
    )
  );

  const archTruncatedIcosidodecahedron = uniquePoints(
    signedSet(
      permutations3([1, 1, 4 * PHI + 1]),
      ALL_SIGNS
    ).concat(
      signedSet(
        evenPermutations3([1, 3 + 2 * PHI, PHI * PHI * PHI]),
        ALL_SIGNS
      ),
      signedSet(
        evenPermutations3([2, PHI * PHI * PHI * PHI, PHI * PHI]),
        ALL_SIGNS
      ),
      signedSet(
        evenPermutations3([
          PHI * PHI,
          2 * PHI * PHI,
          3 * PHI
        ]),
        ALL_SIGNS
      ),
      signedSet(
        evenPermutations3([2 * PHI, 2 + PHI, 1 + 3 * PHI]),
        ALL_SIGNS
      )
    )
  );

  const snubDodecahedronVectors = [
    [-0.661842049459688, 0.749643316229125, 4.194107670504176],
    [-0.385787422704718, 3.492372881971653, 2.499007576926054],
    [1.286059211828145, 1.135430738933843, 3.955677930840437],
    [1.456670353914383, 2.830530832511964, 2.908048458676031],
    [-1.695100093578122, 2.206313670143508, 3.293835881380749]
  ];

  const archSnubDodecahedron = uniquePoints(
    snubDodecahedronVectors.reduce(function (points, vector) {
      return points.concat(
        signedSet(evenPermutations3(vector), EVEN_SIGNS)
      );
    }, [])
  );

  function archimedean(key, name, vertices, view) {
    const axis = findHighSymmetryAxis(vertices, ARCH_AXIS_CANDIDATES);
    const alignedVertices = normalizeIndividual(
      alignAxisToZ(vertices, axis)
    );

    return {
      key: 'arch-' + key,
      group: 'archimedean',
      name: name,
      caption: name,
      view: { yaw: 0.40, pitch: -0.35 },
      vertices: alignedVertices
    };
  }

  const ARCHIMEDEAN = [
    archimedean(
      'truncated-tetrahedron',
      '截角四面体',
      archTruncatedTetrahedron,
      { yaw: 0.60, pitch: 0.30 }
    ),
    archimedean(
      'cuboctahedron',
      '立方八面体',
      archCuboctahedron,
      { yaw: 0.62, pitch: 0.30 }
    ),
    archimedean(
      'truncated-cube',
      '截角立方体',
      archTruncatedCube,
      { yaw: 0.65, pitch: 0.32 }
    ),
    archimedean(
      'truncated-octahedron',
      '截角八面体',
      archTruncatedOctahedron,
      { yaw: 0.62, pitch: 0.30 }
    ),
    archimedean(
      'rhombicuboctahedron',
      '小斜方截半立方体',
      archRhombicuboctahedron,
      { yaw: 0.65, pitch: 0.30 }
    ),
    archimedean(
      'truncated-cuboctahedron',
      '大斜方截半立方体',
      archTruncatedCuboctahedron,
      { yaw: 0.65, pitch: 0.30 }
    ),
    archimedean(
      'snub-cube',
      '扭棱立方体',
      archSnubCube,
      { yaw: 0.42, pitch: 0.25 }
    ),
    archimedean(
      'icosidodecahedron',
      '二十面十二面体',
      archIcosidodecahedron,
      { yaw: 0.50, pitch: 0.30 }
    ),
    archimedean(
      'truncated-dodecahedron',
      '截角十二面体',
      archTruncatedDodecahedron,
      { yaw: 0.50, pitch: 0.30 }
    ),
    archimedean(
      'truncated-icosahedron',
      '截角二十面体',
      archTruncatedIcosahedron,
      { yaw: 0.45, pitch: 0.25 }
    ),
    archimedean(
      'rhombicosidodecahedron',
      '小斜方截半二十面体',
      archRhombicosidodecahedron,
      { yaw: 0.50, pitch: 0.30 }
    ),
    archimedean(
      'truncated-icosidodecahedron',
      '大斜方截半二十面体',
      archTruncatedIcosidodecahedron,
      { yaw: 0.50, pitch: 0.30 }
    ),
    archimedean(
      'snub-dodecahedron',
      '扭棱十二面体',
      archSnubDodecahedron,
      { yaw: 0.42, pitch: 0.25 }
    )
  ];

  function platonic(key, name, caption, vertices) {
    // The regular tetrahedron has S4 axes through opposite edge midpoints.
    // Keep its original S4-aligned frame instead of rotating a C3 axis up.
    if (key === 'tetrahedron') {
      return {
        key: key,
        group: 'platonic',
        name: name,
        caption: caption,
        view: { yaw: 2.30, pitch: 0.35 },
        vertices: normalizeIndividual(vertices)
      };
    }

    const principalAxis = findPrincipalAxis(vertices);
    const alignedVertices = normalizeIndividual(
      alignAxisToZ(vertices, principalAxis)
    );

    return {
      key: key,
      group: 'platonic',
      name: name,
      caption: caption,
      view: { yaw: 0.40, pitch: -0.35 },
      vertices: alignedVertices
    };
  }

  function coordination(cn, key, name, vertices) {
    // For the tetrahedral CN4 case, preserve the S4-aligned orientation.
    if (key === 'tetrahedron') {
      return {
        key: 'cn' + cn + '-' + key,
        cn: cn,
        group: 'coordination',
        name: name,
        caption: name + ' · CN ' + cn,
        view: { yaw: 2.30, pitch: 0.35 },
        vertices: normalizeIndividual(vertices)
      };
    }

    const unitVertices = normalizeIndividual(vertices);
    const principalAxis = findPrincipalAxis(unitVertices);
    const alignedVertices = normalizeIndividual(
      alignAxisToZ(unitVertices, principalAxis)
    );
    const view = key === 'square-planar'
      ? { yaw: 0.35, pitch: -1.25 }
      : { yaw: 0.40, pitch: -0.35 };

    return {
      key: 'cn' + cn + '-' + key,
      cn: cn,
      group: 'coordination',
      name: name,
      caption: name + ' · CN ' + cn,
      view: view,
      vertices: alignedVertices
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

  ARCHIMEDEAN.forEach(function (shape) {
    SHAPES[shape.key] = shape;
  });

  Object.keys(COORDINATION).forEach(function (cn) {
    COORDINATION[cn].forEach(function (shape) {
      SHAPES[shape.key] = shape;
    });
  });

  root.Polyhedra = {
    PLATONIC: PLATONIC,
    ARCHIMEDEAN: ARCHIMEDEAN,
    COORDINATION: COORDINATION,
    SHAPES: SHAPES,
    buildPolyhedron: buildPolyhedron
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));

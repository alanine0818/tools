/* ==========================================================================
   质因数分解引擎
   纯 BigInt 实现，不依赖任何第三方库；按算法逐步拆分合数。
   浏览器中挂到 window.PrimeFactor，Node 中可通过 module.exports 引入（用于测试）。
   ========================================================================== */

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PrimeFactor = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ZERO = 0n;
  const ONE = 1n;
  const TWO = 2n;
  const THREE = 3n;
  const FOUR = 4n;
  const FIVE = 5n;
  const SIX = 6n;
  const SIXTEEN = 16n;
  const TWO64 = 1n << 64n;

  const MAX_DIGITS = 50;
  const DEFAULT_BUDGET_MS = 20000;

  /* ------------------------------------------------------------------------
     基础工具
     ------------------------------------------------------------------------ */

  function now() {
    return typeof performance !== "undefined" && performance.now
      ? performance.now()
      : Date.now();
  }

  function absBig(x) {
    return x < ZERO ? -x : x;
  }

  function mod(x, n) {
    const r = x % n;
    return r < ZERO ? r + n : r;
  }

  function gcd(a, b) {
    a = absBig(a);
    b = absBig(b);
    while (b !== ZERO) {
      const t = a % b;
      a = b;
      b = t;
    }
    return a;
  }

  function bitLength(n) {
    return n === ZERO ? 0 : n.toString(2).length;
  }

  /* 牛顿法求 floor(sqrt(n)) */
  function isqrt(n) {
    if (n < ZERO) {
      throw new RangeError("isqrt 只接受非负整数");
    }
    if (n < TWO) {
      return n;
    }
    let x = ONE << BigInt(Math.ceil(bitLength(n) / 2));
    for (;;) {
      const y = (x + n / x) >> ONE;
      if (y >= x) {
        return x;
      }
      x = y;
    }
  }

  function isSquare(n) {
    if (n < ZERO) {
      return false;
    }
    const r = isqrt(n);
    return r * r === n;
  }

  /* 一些模数下的平方剩余表，用来快速排除绝大多数非平方数 */
  const SQUARE_RESIDUES = (function () {
    function residues(m) {
      const set = new Set();
      for (let i = 0; i < m; i++) {
        set.add((i * i) % m);
      }
      return set;
    }
    return {
      r64: residues(64),
      r9: residues(9),
      r5: residues(5),
      r7: residues(7),
    };
  })();

  function mightBeSquare(n) {
    return (
      SQUARE_RESIDUES.r64.has(Number(n & 63n)) &&
      SQUARE_RESIDUES.r9.has(Number(n % 9n)) &&
      SQUARE_RESIDUES.r5.has(Number(n % 5n)) &&
      SQUARE_RESIDUES.r7.has(Number(n % 7n))
    );
  }

  function powMod(base, exponent, modulus) {
    if (modulus === ONE) {
      return ZERO;
    }
    let result = ONE;
    let b = mod(base, modulus);
    let e = exponent;
    while (e > ZERO) {
      if (e & ONE) {
        result = (result * b) % modulus;
      }
      b = (b * b) % modulus;
      e >>= ONE;
    }
    return result;
  }

  /* 返回 a 在模 m 下的逆元；不存在时返回 null */
  function modInverse(a, m) {
    let oldR = mod(a, m);
    let r = m;
    let oldS = ONE;
    let s = ZERO;
    while (r !== ZERO) {
      const q = oldR / r;
      const tr = oldR - q * r;
      oldR = r;
      r = tr;
      const ts = oldS - q * s;
      oldS = s;
      s = ts;
    }
    if (oldR !== ONE) {
      return null;
    }
    return mod(oldS, m);
  }

  function halfMod(x, n) {
    let r = mod(x, n);
    if (r & ONE) {
      r += n;
    }
    return r >> ONE;
  }

  function randomBelow(n) {
    if (n <= ZERO) {
      throw new RangeError("randomBelow 的界必须为正");
    }
    const bits = bitLength(n);
    const bytes = Math.max(1, Math.ceil(bits / 8));
    const buffer = new Uint8Array(bytes);
    const cryptoObj =
      typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
    if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
      cryptoObj.getRandomValues(buffer);
    } else {
      for (let i = 0; i < bytes; i++) {
        buffer[i] = Math.floor(Math.random() * 256);
      }
    }
    let x = ZERO;
    for (let i = 0; i < bytes; i++) {
      x = (x << 8n) | BigInt(buffer[i]);
    }
    x &= (ONE << BigInt(bits)) - ONE;
    return x % n;
  }

  /* ------------------------------------------------------------------------
     小质数表（≤ 1000）
     ------------------------------------------------------------------------ */

  const SMALL_PRIMES = (function () {
    const limit = 1000;
    const composite = new Uint8Array(limit + 1);
    const primes = [];
    for (let i = 2; i <= limit; i++) {
      if (!composite[i]) {
        primes.push(i);
        for (let j = i * i; j <= limit; j += i) {
          composite[j] = 1;
        }
      }
    }
    return primes;
  })();

  const SMALL_PRIMES_BIG = SMALL_PRIMES.map(function (p) {
    return BigInt(p);
  });

  /* ------------------------------------------------------------------------
     素性检验：Miller–Rabin + 强 Lucas（BPSW 思路）
     ------------------------------------------------------------------------ */

  function millerRabin(n, base) {
    const a = mod(base, n);
    if (a === ZERO) {
      return true;
    }
    let d = n - ONE;
    let s = 0;
    while ((d & ONE) === ZERO) {
      d >>= ONE;
      s += 1;
    }
    let x = powMod(a, d, n);
    if (x === ONE || x === n - ONE) {
      return true;
    }
    for (let i = 1; i < s; i++) {
      x = (x * x) % n;
      if (x === n - ONE) {
        return true;
      }
    }
    return false;
  }

  function jacobi(a, n) {
    if (n <= ZERO || (n & ONE) === ZERO) {
      return 0;
    }
    a = mod(a, n);
    let result = 1;
    while (a !== ZERO) {
      while ((a & ONE) === ZERO) {
        a >>= ONE;
        const r = n & 7n;
        if (r === 3n || r === 5n) {
          result = -result;
        }
      }
      const t = a;
      a = n;
      n = t;
      if ((a & 3n) === 3n && (n & 3n) === 3n) {
        result = -result;
      }
      a %= n;
    }
    return n === ONE ? result : 0;
  }

  /* 计算 U_k, V_k（P = 1，Q = (1 - D) / 4），模 n */
  function lucasUV(k, P, Q, D, n) {
    let U = ONE;
    let V = mod(P, n);
    let Qk = mod(Q, n);
    const bits = k.toString(2);
    for (let i = 1; i < bits.length; i++) {
      U = (U * V) % n;
      V = mod(V * V - TWO * Qk, n);
      Qk = (Qk * Qk) % n;
      if (bits[i] === "1") {
        const nextU = halfMod(P * U + V, n);
        const nextV = halfMod(D * U + P * V, n);
        U = nextU;
        V = nextV;
        Qk = (Qk * Q) % n;
      }
    }
    return [mod(U, n), mod(V, n)];
  }

  function strongLucas(n) {
    if (isSquare(n)) {
      return false;
    }
    let D = ZERO;
    let found = false;
    for (let i = 0; i < 1000; i++) {
      const magnitude = FIVE + TWO * BigInt(i);
      D = i % 2 === 0 ? magnitude : -magnitude;
      const j = jacobi(D, n);
      if (j === -1) {
        found = true;
        break;
      }
      if (j === 0) {
        /* D 与 n 有公因子；n > 1000 时说明 n 是合数 */
        return false;
      }
    }
    if (!found) {
      return false;
    }

    const P = ONE;
    const Q = (ONE - D) / FOUR;
    let d = n + ONE;
    let s = 0;
    while ((d & ONE) === ZERO) {
      d >>= ONE;
      s += 1;
    }

    const uv = lucasUV(d, P, Q, D, n);
    if (uv[0] === ZERO || uv[1] === ZERO) {
      return true;
    }

    let Qk = powMod(mod(Q, n), d, n);
    let V = uv[1];
    for (let r = 1; r < s; r++) {
      V = mod(V * V - TWO * Qk, n);
      Qk = (Qk * Qk) % n;
      if (V === ZERO) {
        return true;
      }
    }
    return false;
  }

  function isPrime(n) {
    if (n < TWO) {
      return false;
    }
    for (let i = 0; i < SMALL_PRIMES_BIG.length; i++) {
      const p = SMALL_PRIMES_BIG[i];
      if (n === p) {
        return true;
      }
      if (n % p === ZERO) {
        return false;
      }
    }

    if (n < TWO64) {
      /* 对 n < 2^64 确定性的七组底数 */
      const bases = [
        2n,
        325n,
        9375n,
        28178n,
        450775n,
        9780504n,
        1795265022n,
      ];
      for (let i = 0; i < bases.length; i++) {
        if (!millerRabin(n, bases[i])) {
          return false;
        }
      }
      return true;
    }

    /* 更大的数：前 12 个素数底 + 强 Lucas，未发现反例的 BPSW 组合 */
    const bases = [
      2n,
      3n,
      5n,
      7n,
      11n,
      13n,
      17n,
      19n,
      23n,
      29n,
      31n,
      37n,
    ];
    for (let i = 0; i < bases.length; i++) {
      if (!millerRabin(n, bases[i])) {
        return false;
      }
    }
    return strongLucas(n);
  }

  /* ------------------------------------------------------------------------
     运行上下文：总时限、取消信号、协作式让出主线程
     ------------------------------------------------------------------------ */

  class StopError extends Error {
    constructor(kind) {
      super(kind);
      this.name = "StopError";
      this.kind = kind;
    }
  }

  class Context {
    constructor(budgetMs, signal) {
      this.startedAt = now();
      this.deadline = this.startedAt + budgetMs;
      this.signal = signal || null;
      this.lastYield = this.startedAt;
    }

    check() {
      if (this.signal && this.signal.aborted) {
        throw new StopError("cancelled");
      }
      if (now() > this.deadline) {
        throw new StopError("timeout");
      }
    }

    async maybeYield(force) {
      this.check();
      const t = now();
      if (force || t - this.lastYield >= 35) {
        this.lastYield = t;
        await new Promise(function (resolve) {
          setTimeout(resolve, 0);
        });
        this.check();
      }
    }
  }

  /* ------------------------------------------------------------------------
     1. 朴素试除法
     ------------------------------------------------------------------------ */

  async function findTrial(n, ctx) {
    if (n % TWO === ZERO) {
      return TWO;
    }
    if (n % THREE === ZERO) {
      return THREE;
    }
    if (n % FIVE === ZERO) {
      return FIVE;
    }

    /* 驱动层已除去 1000 以内的小质数，这里从 1009 开始 */
    let d = 1009n;
    const limit = isqrt(n);
    let steps = 0;
    while (d <= limit) {
      if (n % d === ZERO) {
        return d;
      }
      d += TWO;
      if (d % THREE === ZERO) {
        d += TWO;
      }
      if (d % FIVE === ZERO) {
        d += TWO;
      }
      steps += 1;
      if ((steps & 8191) === 0) {
        await ctx.maybeYield();
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     2. 费马法：n = a² - b² = (a - b)(a + b)
     ------------------------------------------------------------------------ */

  async function findFermat(n, ctx, maxIterations) {
    if (n % TWO === ZERO) {
      return TWO;
    }
    let a = isqrt(n);
    if (a * a < n) {
      a += ONE;
    }
    let b2 = a * a - n;
    let iterations = 0;
    const limit = maxIterations === undefined ? Infinity : maxIterations;

    while (iterations < limit) {
      if (mightBeSquare(b2)) {
        const b = isqrt(b2);
        if (b * b === b2) {
          const d = a - b;
          if (d > ONE && d < n) {
            return d;
          }
          const e = a + b;
          if (e > ONE && e < n) {
            return e;
          }
        }
      }
      a += ONE;
      b2 += TWO * a - ONE;
      iterations += 1;
      if ((iterations & 4095) === 0) {
        await ctx.maybeYield();
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     3. 波拉德 ρ 法（Brent 改进版）
     ------------------------------------------------------------------------ */

  async function findRho(n, ctx, maxSteps) {
    if (n % TWO === ZERO) {
      return TWO;
    }
    if (n % THREE === ZERO) {
      return THREE;
    }
    if (n % FIVE === ZERO) {
      return FIVE;
    }

    const limit = maxSteps === undefined ? Infinity : maxSteps;
    let totalSteps = 0;

    for (;;) {
      ctx.check();
      const c = ONE + randomBelow(n - ONE);
      let y = TWO + randomBelow(n < FIVE ? ONE : n - FOUR);
      if (y >= n) {
        y = TWO;
      }
      let r = ONE;
      let q = ONE;
      let g = ONE;
      let x = y;
      let ys = y;
      const m = 128n;

      while (g === ONE) {
        x = y;
        for (let i = ZERO; i < r; i++) {
          y = (y * y + c) % n;
        }
        let k = ZERO;
        while (k < r && g === ONE) {
          ys = y;
          const remaining = r - k;
          const batch = m < remaining ? m : remaining;
          for (let i = ZERO; i < batch; i++) {
            y = (y * y + c) % n;
            q = (q * absBig(x - y)) % n;
          }
          g = gcd(q, n);
          k += batch;
          totalSteps += Number(batch);
          if (totalSteps >= limit) {
            return null;
          }
          await ctx.maybeYield();
        }
        r <<= ONE;
      }

      if (g === n) {
        /* 乘积把两个因子一起吞掉了，退回逐步求 gcd */
        g = ONE;
        while (g === ONE) {
          ys = (ys * ys + c) % n;
          g = gcd(absBig(x - ys), n);
          totalSteps += 1;
          if (totalSteps >= limit) {
            return null;
          }
          if ((totalSteps & 8191) === 0) {
            await ctx.maybeYield();
          }
        }
      }

      if (g !== n && g !== ONE) {
        return g;
      }
      /* g === n：更换 c 重来 */
    }
  }

  /* ------------------------------------------------------------------------
     4. SQUFOF（Shanks 平方形式分解法）
     适合 64 位以内的整数；更大的数会很快耗尽迭代次数或时限。
     ------------------------------------------------------------------------ */

  function squfofPhase2(N, a0, P, Q) {
    if (!mightBeSquare(Q)) {
      return null;
    }
    const s = isqrt(Q);
    if (s === ZERO || s * s !== Q) {
      return null;
    }

    const b0 = (a0 - P) / s;
    let P0 = b0 * s + P;
    let Q0 = s;
    const numerator = N - P0 * P0;
    if (numerator % Q0 !== ZERO) {
      return null;
    }
    let Q1 = numerator / Q0;
    if (Q1 === ZERO) {
      return null;
    }

    for (let i = 0; i < 100000; i++) {
      const b = (a0 + P0) / Q1;
      const P1 = b * Q1 - P0;
      const Qnext = Q0 + b * (P0 - P1);
      if (P1 === P0) {
        let g = gcd(N, P1);
        if (g > ONE && g < N) {
          return g;
        }
        g = gcd(N, Q0);
        if (g > ONE && g < N) {
          return g;
        }
        return null;
      }
      Q0 = Q1;
      Q1 = Qnext;
      P0 = P1;
      if (Q1 === ZERO) {
        return null;
      }
    }
    return null;
  }

  const SQUFOF_MULTIPLIERS = [
    1n,
    3n,
    5n,
    7n,
    11n,
    13n,
    15n,
    17n,
    19n,
    21n,
    23n,
    29n,
    31n,
    33n,
    35n,
    37n,
    41n,
    43n,
    47n,
    53n,
    57n,
    59n,
    61n,
    67n,
    71n,
  ];

  async function findSqufof(n, ctx, maxIterations) {
    if (n % TWO === ZERO) {
      return TWO;
    }
    if (n % THREE === ZERO) {
      return THREE;
    }
    if (n % FIVE === ZERO) {
      return FIVE;
    }

    const rootN = isqrt(n);
    if (rootN * rootN === n) {
      return rootN;
    }

    const limit = maxIterations === undefined ? 300000 : maxIterations;

    for (let m = 0; m < SQUFOF_MULTIPLIERS.length; m++) {
      ctx.check();
      const multiplier = SQUFOF_MULTIPLIERS[m];
      const N = multiplier * n;
      const a0 = isqrt(N);
      if (a0 * a0 === N) {
        const g = gcd(a0, n);
        if (g > ONE && g < n) {
          return g;
        }
        continue;
      }

      let P = a0;
      let Qprev = ONE;
      let Q = N - a0 * a0;
      let iterations = 0;

      while (iterations < limit) {
        /* 当前对应下标 i = iterations + 1；偶数下标的 Q 才做平方检测 */
        if ((iterations & 1) === 1 && mightBeSquare(Q)) {
          const found = squfofPhase2(N, a0, P, Q);
          if (found !== null) {
            const g = gcd(found, n);
            if (g > ONE && g < n) {
              return g;
            }
          }
        }

        const b = (a0 + P) / Q;
        const Pnext = b * Q - P;
        const Qnext = Qprev + b * (P - Pnext);
        if (Qnext <= ZERO) {
          break;
        }
        Qprev = Q;
        Q = Qnext;
        P = Pnext;
        iterations += 1;
        if ((iterations & 1023) === 0) {
          await ctx.maybeYield();
        }
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     5. 椭圆曲线法（ECM）
     使用 Montgomery 曲线与 Suyama 参数化，只做第一阶段（B1 光滑阶）。
     ------------------------------------------------------------------------ */

  const primePowerCache = new Map();

  function getPrimePowers(bound) {
    const cached = primePowerCache.get(bound);
    if (cached) {
      return cached;
    }
    const sieve = new Uint8Array(bound + 1);
    const list = [];
    const bigBound = BigInt(bound);
    for (let i = 2; i <= bound; i++) {
      if (!sieve[i]) {
        for (let j = i * i; j <= bound; j += i) {
          sieve[j] = 1;
        }
        let pe = BigInt(i);
        while (pe * BigInt(i) <= bigBound) {
          pe *= BigInt(i);
        }
        list.push(pe);
      }
    }
    primePowerCache.set(bound, list);
    return list;
  }

  function xDBL(point, a24, n) {
    const X = point[0];
    const Z = point[1];
    const sum = mod(X + Z, n);
    const diff = mod(X - Z, n);
    const sum2 = (sum * sum) % n;
    const diff2 = (diff * diff) % n;
    const fourXZ = mod(sum2 - diff2, n);
    return [
      (sum2 * diff2) % n,
      (fourXZ * mod(diff2 + a24 * fourXZ, n)) % n,
    ];
  }

  /* P + Q，其中 diff = P - Q */
  function xADD(pointP, pointQ, diff, n) {
    const X1 = pointP[0];
    const Z1 = pointP[1];
    const X2 = pointQ[0];
    const Z2 = pointQ[1];
    const Xd = diff[0];
    const Zd = diff[1];
    const u = (mod(X1 - Z1, n) * mod(X2 + Z2, n)) % n;
    const v = (mod(X1 + Z1, n) * mod(X2 - Z2, n)) % n;
    const up = mod(u + v, n);
    const um = mod(u - v, n);
    return [(up * up % n) * Zd % n, (um * um % n) * Xd % n];
  }

  function xMul(point, scalar, n, a24) {
    if (scalar === ZERO) {
      return [ZERO, ZERO];
    }
    if (scalar === ONE) {
      return point;
    }
    let r0 = point;
    let r1 = xDBL(point, a24, n);
    const bits = scalar.toString(2);
    for (let i = 1; i < bits.length; i++) {
      if (bits[i] === "0") {
        r1 = xADD(r0, r1, point, n);
        r0 = xDBL(r0, a24, n);
      } else {
        r0 = xADD(r0, r1, point, n);
        r1 = xDBL(r1, a24, n);
      }
    }
    return r0;
  }

  async function ecmOneCurve(n, bound, ctx) {
    const sigma = SIX + randomBelow(n < 8n ? ONE : n - SIX);
    const u = mod(sigma * sigma - FIVE, n);
    const v = mod(FOUR * sigma, n);
    const x = mod(u * u * u, n);
    const z = mod(v * v * v, n);

    /* a24 = (v - u)^3 (3u + v) / (16 u^3 v) */
    const denominator = mod(SIXTEEN * x * v, n);
    const g = gcd(denominator, n);
    if (g > ONE) {
      return g < n ? g : null;
    }
    const inverse = modInverse(denominator, n);
    if (inverse === null) {
      return null;
    }
    const numerator = mod((v - u) * (v - u) * (v - u) * (THREE * u + v), n);
    const a24 = (numerator * inverse) % n;

    let point = [x, z];
    const primePowers = getPrimePowers(bound);
    let product = ONE;
    let checked = 0;

    for (let i = 0; i < primePowers.length; i++) {
      point = xMul(point, primePowers[i], n, a24);
      if (point[1] === ZERO) {
        return null;
      }
      product = (product * point[1]) % n;
      checked += 1;
      if ((checked & 15) === 0) {
        const factor = gcd(product, n);
        if (factor > ONE) {
          return factor < n ? factor : null;
        }
        product = ONE;
        await ctx.maybeYield();
      }
    }

    if (product !== ONE) {
      const factor = gcd(product, n);
      if (factor > ONE) {
        return factor < n ? factor : null;
      }
    }
    return null;
  }

  async function findEcm(n, ctx) {
    /* 逐步提高 B1 与曲线数；总时限由 ctx 控制 */
    const schedule = [
      { bound: 2000, curves: 25 },
      { bound: 11000, curves: 50 },
      { bound: 50000, curves: 100 },
      { bound: 250000, curves: 200 },
    ];

    for (let s = 0; s < schedule.length; s++) {
      const stage = schedule[s];
      for (let c = 0; c < stage.curves; c++) {
        ctx.check();
        const factor = await ecmOneCurve(n, stage.bound, ctx);
        if (factor !== null && factor > ONE && factor < n) {
          return factor;
        }
        await ctx.maybeYield();
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     自动策略
     ------------------------------------------------------------------------ */

  async function findAuto(n, ctx) {
    /* 先给费马法一个短机会：对紧挨着的两个因子非常快 */
    const fermatFactor = await findFermat(n, ctx, 20000);
    if (fermatFactor !== null) {
      return { factor: fermatFactor, via: "fermat" };
    }

    if (n < TWO64) {
      const squfofFactor = await findSqufof(n, ctx, 200000);
      if (squfofFactor !== null) {
        return { factor: squfofFactor, via: "squfof" };
      }
    }

    /* ρ 法只给有限步数，避免在大数上耗光全部时间 */
    const rhoFactor = await findRho(n, ctx, 250000);
    if (rhoFactor !== null) {
      return { factor: rhoFactor, via: "rho" };
    }

    const ecmFactor = await findEcm(n, ctx);
    if (ecmFactor !== null) {
      return { factor: ecmFactor, via: "ecm" };
    }
    return null;
  }

  async function findFactor(n, method, ctx) {
    switch (method) {
      case "trial":
        return pack(await findTrial(n, ctx), "trial");
      case "fermat":
        return pack(await findFermat(n, ctx), "fermat");
      case "rho":
        return pack(await findRho(n, ctx), "rho");
      case "ecm":
        return pack(await findEcm(n, ctx), "ecm");
      case "squfof":
        return pack(await findSqufof(n, ctx), "squfof");
      case "auto":
      default:
        return findAuto(n, ctx);
    }

    function pack(factor, via) {
      return factor === null ? null : { factor: factor, via: via };
    }
  }

  /* ------------------------------------------------------------------------
     主流程
     ------------------------------------------------------------------------ */

  const METHOD_LABELS = {
    auto: "自动",
    trial: "朴素试除法",
    fermat: "费马法",
    rho: "波拉德 ρ 法",
    ecm: "椭圆曲线法（ECM）",
    squfof: "SQUFOF",
    small: "小质数试除",
    prime: "素性检验",
  };

  async function factorize(input, options) {
    const opts = options || {};
    const method = opts.method || "auto";
    const budgetMs = opts.budgetMs === undefined ? DEFAULT_BUDGET_MS : opts.budgetMs;
    const n = typeof input === "bigint" ? input : BigInt(input);

    if (n < ZERO) {
      throw new RangeError("只能分解非负整数");
    }
    if (n === ZERO) {
      throw new RangeError("0 不能分解质因数");
    }

    const ctx = new Context(budgetMs, opts.signal);
    const groups = new Map();
    let complete = false;
    let reason = "ok";

    function addFactor(prime, exponent, via) {
      const key = prime.toString();
      const existing = groups.get(key);
      if (existing) {
        existing.exponent += exponent;
      } else {
        groups.set(key, {
          prime: prime,
          exponent: exponent,
          via: via,
        });
      }
    }

    async function factorRecursive(value, via) {
      ctx.check();
      if (value === ONE) {
        return;
      }
      if (isPrime(value)) {
        addFactor(value, 1, via);
        return;
      }

      const found = await findFactor(value, method, ctx);
      if (found === null) {
        throw new StopError("failed");
      }
      const d = found.factor;
      if (d === null || d <= ONE || d >= value) {
        throw new StopError("failed");
      }

      await factorRecursive(d, found.via);
      await factorRecursive(value / d, found.via);
    }

    try {
      /* 所有算法都先除去 1000 以内的小质数 */
      let rest = n;
      for (let i = 0; i < SMALL_PRIMES_BIG.length; i++) {
        const p = SMALL_PRIMES_BIG[i];
        if (rest % p === ZERO) {
          let exponent = 0;
          do {
            rest /= p;
            exponent += 1;
          } while (rest % p === ZERO);
          addFactor(p, exponent, "small");
        }
        if (rest === ONE) {
          break;
        }
      }
      await ctx.maybeYield(true);

      if (rest > ONE) {
        await factorRecursive(rest, "prime");
      }
    } catch (error) {
      if (error instanceof StopError) {
        reason = error.kind;
      } else {
        throw error;
      }
    }

    const factors = Array.from(groups.values()).sort(function (a, b) {
      if (a.prime < b.prime) {
        return -1;
      }
      if (a.prime > b.prime) {
        return 1;
      }
      return 0;
    });

    let product = ONE;
    for (let i = 0; i < factors.length; i++) {
      product *= factors[i].prime ** BigInt(factors[i].exponent);
    }
    const remaining = n / product;
    complete = remaining === ONE;
    if (complete && reason !== "cancelled") {
      reason = "ok";
    }

    let phi = null;
    if (complete) {
      phi = ONE;
      for (let i = 0; i < factors.length; i++) {
        const f = factors[i];
        phi *= (f.prime - ONE) * f.prime ** BigInt(f.exponent - 1);
      }
    }

    const isPrimeInput =
      complete && factors.length === 1 && factors[0].exponent === 1 && n > ONE;

    if (!complete && reason === "ok") {
      reason = "failed";
    }

    return {
      n: n,
      method: method,
      methodLabel: METHOD_LABELS[method] || method,
      factors: factors,
      phi: phi,
      complete: complete,
      remaining: remaining,
      isPrime: isPrimeInput,
      reason: reason,
      elapsedMs: now() - ctx.startedAt,
    };
  }

  return {
    MAX_DIGITS: MAX_DIGITS,
    DEFAULT_BUDGET_MS: DEFAULT_BUDGET_MS,
    METHOD_LABELS: METHOD_LABELS,
    factorize: factorize,
    isPrime: isPrime,
    /* 以下导出主要供测试与调试使用 */
    _internals: {
      gcd: gcd,
      isqrt: isqrt,
      isSquare: isSquare,
      isPrime: isPrime,
      findTrial: findTrial,
      findFermat: findFermat,
      findRho: findRho,
      findSqufof: findSqufof,
      findEcm: findEcm,
      findAuto: findAuto,
      Context: Context,
    },
  };
});

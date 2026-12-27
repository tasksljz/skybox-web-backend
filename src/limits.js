/** 令牌桶：take(n) 返回 false 表示超限。 */
export class Bucket {
  constructor(rate, burst, now = Date.now) {
    Object.assign(this, { rate, burst, now, tokens: burst, at: now() });
  }
  take(n = 1) {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + Math.max(0, t - this.at) / 1000 * this.rate);
    this.at = t;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

/** 按 key（如 IP）分桶，自动清理已回满的桶。 */
export class KeyedLimiter {
  buckets = new Map();
  constructor(rate, burst, now = Date.now) { Object.assign(this, { rate, burst, now }); }
  take(key) {
    if (this.buckets.size > 10000) this.sweep();
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, b = new Bucket(this.rate, this.burst, this.now));
    return b.take();
  }
  sweep() {
    const t = this.now();
    for (const [k, b] of this.buckets) if (b.tokens + (t - b.at) / 1000 * b.rate >= b.burst) this.buckets.delete(k);
  }
}

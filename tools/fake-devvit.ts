/*
 * In-memory stand-in for '@devvit/web/server', for unit tests only (tools/test-loader.mjs).
 * Covers the Redis, Reddit and context calls Stitchling's server makes.
 */
type ZMember = { member: string; score: number };

const strings = new Map<string, string>();
const hashes = new Map<string, Map<string, string>>();
const zsets = new Map<string, Map<string, number>>();
const versions = new Map<string, number>();
const bump = (k: string) => versions.set(k, (versions.get(k) ?? 0) + 1);
const h = (k: string) => hashes.get(k) ?? (hashes.set(k, new Map()), hashes.get(k)!);
const z = (k: string) => zsets.get(k) ?? (zsets.set(k, new Map()), zsets.get(k)!);

const base = {
  async get(k: string) {
    return strings.get(k);
  },
  async set(k: string, v: string, o?: { nx?: boolean; expiration?: Date }) {
    if (o?.nx && strings.has(k)) return '';
    strings.set(k, v);
    bump(k);
    return 'OK';
  },
  async del(...ks: string[]) {
    for (const k of ks) {
      strings.delete(k);
      hashes.delete(k);
      zsets.delete(k);
      bump(k);
    }
  },
  async incrBy(k: string, n: number) {
    const v = Number(strings.get(k) ?? 0) + n;
    strings.set(k, String(v));
    bump(k);
    return v;
  },
  async hGet(k: string, f: string) {
    return hashes.get(k)?.get(f);
  },
  async hGetAll(k: string) {
    return Object.fromEntries(hashes.get(k) ?? []);
  },
  async hSet(k: string, fv: Record<string, string>) {
    const m = h(k);
    let added = 0;
    for (const [f, v] of Object.entries(fv)) {
      if (!m.has(f)) added++;
      m.set(f, v);
    }
    bump(k);
    return added;
  },
  async hDel(k: string, fs: string[]) {
    const m = hashes.get(k);
    let n = 0;
    for (const f of fs) if (m?.delete(f)) n++;
    bump(k);
    return n;
  },
  async hIncrBy(k: string, f: string, n: number) {
    const m = h(k);
    const v = Number(m.get(f) ?? 0) + n;
    m.set(f, String(v));
    bump(k);
    return v;
  },
  async hKeys(k: string) {
    return [...(hashes.get(k)?.keys() ?? [])];
  },
  async hLen(k: string) {
    return hashes.get(k)?.size ?? 0;
  },
  async zAdd(k: string, ...ms: ZMember[]) {
    const m = z(k);
    for (const x of ms) m.set(x.member, x.score);
    bump(k);
    return ms.length;
  },
  async zRange(k: string, start: number, stop: number, o?: { by?: string; reverse?: boolean }) {
    const all = [...(zsets.get(k) ?? [])].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
    if (o?.reverse) all.reverse();
    return all.slice(start, stop === -1 ? undefined : stop + 1);
  },
  async zRem(k: string, ms: string[]) {
    let n = 0;
    for (const x of ms) if (zsets.get(k)?.delete(x)) n++;
    bump(k);
    return n;
  },
  async zRemRangeByScore(k: string, min: number, max: number) {
    const m = zsets.get(k);
    let n = 0;
    for (const [x, s] of m ?? []) if (s >= min && s <= max) (m!.delete(x), n++);
    bump(k);
    return n;
  },
  async zCard(k: string) {
    return zsets.get(k)?.size ?? 0;
  },
  async zScore(k: string, x: string) {
    return zsets.get(k)?.get(x);
  },
};

export const redis = {
  ...base,
  async watch(...keys: string[]) {
    const seen = keys.map((k) => versions.get(k) ?? 0);
    const queue: (() => Promise<unknown>)[] = [];
    const tx = {
      async multi() {},
      async unwatch() {
        return tx;
      },
      async exec() {
        if (keys.some((k, i) => (versions.get(k) ?? 0) !== seen[i])) return null;
        const out = [];
        for (const q of queue) out.push(await q());
        return out;
      },
      hSet: async (k: string, fv: Record<string, string>) => (queue.push(() => base.hSet(k, fv)), tx),
      hIncrBy: async (k: string, f: string, n: number) => (queue.push(() => base.hIncrBy(k, f, n)), tx),
      zAdd: async (k: string, ...ms: ZMember[]) => (queue.push(() => base.zAdd(k, ...ms)), tx),
    };
    return tx;
  },
};

export const context = {
  subredditName: 'StitchlingTest',
  subredditId: 't5_test',
  userId: undefined as `t2_${string}` | undefined,
  username: undefined as string | undefined,
  postId: undefined as `t3_${string}` | undefined,
};

export const posts: { id: string; title: string; runAs: string; postData: unknown; pinned?: boolean; removed?: boolean; deleted?: boolean; flair?: string }[] = [];
export const comments: { id: string; postId: string; text: string; runAs: string; sticky: boolean }[] = [];
export const flairs = new Map<string, string>();
/** Usernames the app subscribed to the subreddit, as them. */
export const joins: string[] = [];
export const users = new Map<string, { createdAt: Date; mod: boolean }>();

export const reddit = {
  async submitCustomPost(o: { title: string; runAs?: string; postData?: unknown }) {
    const id = `t3_${posts.length + 1}`;
    const post: (typeof posts)[number] = { id, title: o.title, runAs: o.runAs ?? 'APP', postData: o.postData };
    posts.push(post);
    return { id, sticky: async () => void (post.pinned = true) };
  },
  async submitComment(o: { id: string; text: string; runAs?: string }) {
    const c = { id: `t1_${comments.length + 1}`, postId: o.id, text: o.text, runAs: o.runAs ?? 'APP', sticky: false };
    comments.push(c);
    return { id: c.id, permalink: `/r/x/comments/${o.id}/_/${c.id}`, distinguish: async (sticky?: boolean) => void (c.sticky = !!sticky) };
  },
  async getUserById(id: string) {
    const u = users.get(id) ?? { createdAt: new Date(Date.now() - 400 * 86_400_000), mod: false };
    return { createdAt: u.createdAt, getModPermissionsForSubreddit: async () => (u.mod ? ['all'] : []) };
  },
  /** The app's own account; the fake has none, so a reset relies on the posts it recorded. */
  async getAppUser() {
    return undefined;
  },
  async getPostById(id: string) {
    const post = posts.find((p) => p.id === id);
    return { id, numberOfComments: comments.filter((c) => c.postId === id).length, isRemoved: () => !!post?.removed, isSpam: () => false, delete: async () => void (post && (post.deleted = true)), remove: async () => void (post && (post.removed = true)), unsticky: async () => void (post && (post.pinned = false)) };
  },
  async getCurrentSubreddit() {
    return { getUserFlair: async ({ usernames }: { usernames: string[] }) => ({ users: usernames.map((u) => ({ flairText: flairs.get(u) ?? '' })) }) };
  },
  async subscribeToCurrentSubreddit() {
    joins.push(context.username ?? '');
  },
  async setPostFlair(o: { postId: string; text: string }) {
    const post = posts.find((p) => p.id === o.postId);
    if (post) post.flair = o.text;
  },
  async setUserFlair(o: { username: string; text: string }) {
    flairs.set(o.username, o.text);
  },
  async removeUserFlair(_sub: string, username: string) {
    flairs.delete(username);
  },
};

/** Test helper: act as a user on a post. */
export const as = (userId: string | null, name: string | null, postId?: string) => {
  context.userId = userId && userId.startsWith('t2_') ? (userId as `t2_${string}`) : undefined;
  context.username = name ?? undefined;
  context.postId = postId && postId.startsWith('t3_') ? (postId as `t3_${string}`) : undefined;
};

export const dump = { strings, hashes, zsets };

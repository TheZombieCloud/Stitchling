const strings = new Map();
const hashes = new Map();
const zsets = new Map();
const versions = new Map();
const bump = (k) => versions.set(k, (versions.get(k) ?? 0) + 1);
const h = (k) => hashes.get(k) ?? (hashes.set(k, new Map()), hashes.get(k));
const z = (k) => zsets.get(k) ?? (zsets.set(k, new Map()), zsets.get(k));
const base = {
    async get(k) {
        return strings.get(k);
    },
    async set(k, v, o) {
        if (o?.nx && strings.has(k))
            return '';
        strings.set(k, v);
        bump(k);
        return 'OK';
    },
    async del(...ks) {
        for (const k of ks) {
            strings.delete(k);
            hashes.delete(k);
            zsets.delete(k);
            bump(k);
        }
    },
    async incrBy(k, n) {
        const v = Number(strings.get(k) ?? 0) + n;
        strings.set(k, String(v));
        bump(k);
        return v;
    },
    async hGet(k, f) {
        return hashes.get(k)?.get(f);
    },
    async hGetAll(k) {
        return Object.fromEntries(hashes.get(k) ?? []);
    },
    async hSet(k, fv) {
        const m = h(k);
        let added = 0;
        for (const [f, v] of Object.entries(fv)) {
            if (!m.has(f))
                added++;
            m.set(f, v);
        }
        bump(k);
        return added;
    },
    async hDel(k, fs) {
        const m = hashes.get(k);
        let n = 0;
        for (const f of fs)
            if (m?.delete(f))
                n++;
        bump(k);
        return n;
    },
    async hIncrBy(k, f, n) {
        const m = h(k);
        const v = Number(m.get(f) ?? 0) + n;
        m.set(f, String(v));
        bump(k);
        return v;
    },
    async hKeys(k) {
        return [...(hashes.get(k)?.keys() ?? [])];
    },
    async hLen(k) {
        return hashes.get(k)?.size ?? 0;
    },
    async zAdd(k, ...ms) {
        const m = z(k);
        for (const x of ms)
            m.set(x.member, x.score);
        bump(k);
        return ms.length;
    },
    async zRange(k, start, stop) {
        const all = [...(zsets.get(k) ?? [])].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
        return all.slice(start, stop === -1 ? undefined : stop + 1);
    },
    async zRem(k, ms) {
        let n = 0;
        for (const x of ms)
            if (zsets.get(k)?.delete(x))
                n++;
        bump(k);
        return n;
    },
    async zRemRangeByScore(k, min, max) {
        const m = zsets.get(k);
        let n = 0;
        for (const [x, s] of m ?? [])
            if (s >= min && s <= max)
                (m.delete(x), n++);
        bump(k);
        return n;
    },
    async zCard(k) {
        return zsets.get(k)?.size ?? 0;
    },
    async zScore(k, x) {
        return zsets.get(k)?.get(x);
    },
};
export const redis = {
    ...base,
    async watch(...keys) {
        const seen = keys.map((k) => versions.get(k) ?? 0);
        const queue = [];
        const tx = {
            async multi() { },
            async unwatch() {
                return tx;
            },
            async exec() {
                if (keys.some((k, i) => (versions.get(k) ?? 0) !== seen[i]))
                    return null;
                const out = [];
                for (const q of queue)
                    out.push(await q());
                return out;
            },
            hSet: async (k, fv) => (queue.push(() => base.hSet(k, fv)), tx),
            hIncrBy: async (k, f, n) => (queue.push(() => base.hIncrBy(k, f, n)), tx),
            zAdd: async (k, ...ms) => (queue.push(() => base.zAdd(k, ...ms)), tx),
        };
        return tx;
    },
};
export const context = {
    subredditName: 'StitchlingTest',
    subredditId: 't5_test',
    userId: undefined,
    username: undefined,
    postId: undefined,
};
export const sent = [];
export const realtime = {
    async send(channel, msg) {
        if (channel.includes(':'))
            throw new Error('no colons in channel names');
        sent.push({ channel, msg });
    },
};
export const posts = [];
export const comments = [];
export const flairs = new Map();
export const users = new Map();
export const reddit = {
    async submitCustomPost(o) {
        const id = `t3_${posts.length + 1}`;
        posts.push({ id, title: o.title, runAs: o.runAs ?? 'APP', postData: o.postData });
        return { id };
    },
    async submitComment(o) {
        const c = { id: `t1_${comments.length + 1}`, postId: o.id, text: o.text, runAs: o.runAs ?? 'APP', sticky: false };
        comments.push(c);
        return { id: c.id, permalink: `/r/x/comments/${o.id}/_/${c.id}`, distinguish: async (sticky) => void (c.sticky = !!sticky) };
    },
    async getUserById(id) {
        const u = users.get(id) ?? { createdAt: new Date(Date.now() - 400 * 86_400_000), mod: false };
        return { createdAt: u.createdAt, getModPermissionsForSubreddit: async () => (u.mod ? ['all'] : []) };
    },
    async getPostById(id) {
        return { id, numberOfComments: comments.filter((c) => c.postId === id).length };
    },
    async getCurrentSubreddit() {
        return { getUserFlair: async ({ usernames }) => ({ users: usernames.map((u) => ({ flairText: flairs.get(u) ?? '' })) }) };
    },
    async setUserFlair(o) {
        flairs.set(o.username, o.text);
    },
    async removeUserFlair(_sub, username) {
        flairs.delete(username);
    },
};
/** Test helper: act as a user on a post. */
export const as = (userId, name, postId) => {
    context.userId = userId && userId.startsWith('t2_') ? userId : undefined;
    context.username = name ?? undefined;
    context.postId = postId && postId.startsWith('t3_') ? postId : undefined;
};
export const dump = { strings, hashes, zsets };
//# sourceMappingURL=fake-devvit.js.map
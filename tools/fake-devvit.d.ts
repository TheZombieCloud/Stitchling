type ZMember = {
    member: string;
    score: number;
};
export declare const redis: {
    watch(...keys: string[]): Promise<{
        multi(): Promise<void>;
        unwatch(): Promise</*elided*/ any>;
        exec(): Promise<unknown[] | null>;
        hSet: (k: string, fv: Record<string, string>) => Promise</*elided*/ any>;
        hIncrBy: (k: string, f: string, n: number) => Promise</*elided*/ any>;
        zAdd: (k: string, ...ms: ZMember[]) => Promise</*elided*/ any>;
    }>;
    get(k: string): Promise<string | undefined>;
    set(k: string, v: string, o?: {
        nx?: boolean;
        expiration?: Date;
    }): Promise<"" | "OK">;
    del(...ks: string[]): Promise<void>;
    incrBy(k: string, n: number): Promise<number>;
    hGet(k: string, f: string): Promise<string | undefined>;
    hGetAll(k: string): Promise<{
        [k: string]: string;
    }>;
    hSet(k: string, fv: Record<string, string>): Promise<number>;
    hDel(k: string, fs: string[]): Promise<number>;
    hIncrBy(k: string, f: string, n: number): Promise<number>;
    hKeys(k: string): Promise<string[]>;
    hLen(k: string): Promise<number>;
    zAdd(k: string, ...ms: ZMember[]): Promise<number>;
    zRange(k: string, start: number, stop: number): Promise<{
        member: string;
        score: number;
    }[]>;
    zRem(k: string, ms: string[]): Promise<number>;
    zRemRangeByScore(k: string, min: number, max: number): Promise<number>;
    zCard(k: string): Promise<number>;
    zScore(k: string, x: string): Promise<number | undefined>;
};
export declare const context: {
    subredditName: string;
    subredditId: string;
    userId: `t2_${string}` | undefined;
    username: string | undefined;
    postId: `t3_${string}` | undefined;
};
export declare const sent: {
    channel: string;
    msg: unknown;
}[];
export declare const realtime: {
    send(channel: string, msg: unknown): Promise<void>;
};
export declare const posts: {
    id: string;
    title: string;
    runAs: string;
    postData: unknown;
}[];
export declare const comments: {
    id: string;
    postId: string;
    text: string;
    runAs: string;
    sticky: boolean;
}[];
export declare const flairs: Map<string, string>;
export declare const users: Map<string, {
    createdAt: Date;
    mod: boolean;
}>;
export declare const reddit: {
    submitCustomPost(o: {
        title: string;
        runAs?: string;
        postData?: unknown;
    }): Promise<{
        id: string;
    }>;
    submitComment(o: {
        id: string;
        text: string;
        runAs?: string;
    }): Promise<{
        id: string;
        permalink: string;
        distinguish: (sticky?: boolean) => Promise<undefined>;
    }>;
    getUserById(id: string): Promise<{
        createdAt: Date;
        getModPermissionsForSubreddit: () => Promise<string[]>;
    }>;
    getPostById(id: string): Promise<{
        id: string;
        numberOfComments: number;
    }>;
    getCurrentSubreddit(): Promise<{
        getUserFlair: ({ usernames }: {
            usernames: string[];
        }) => Promise<{
            users: {
                flairText: string;
            }[];
        }>;
    }>;
    setUserFlair(o: {
        username: string;
        text: string;
    }): Promise<void>;
    removeUserFlair(_sub: string, username: string): Promise<void>;
};
/** Test helper: act as a user on a post. */
export declare const as: (userId: string | null, name: string | null, postId?: string) => void;
export declare const dump: {
    strings: Map<string, string>;
    hashes: Map<string, Map<string, string>>;
    zsets: Map<string, Map<string, number>>;
};
export {};

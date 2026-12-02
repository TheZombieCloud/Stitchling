import { context, reddit } from '@devvit/web/server';
import { POST_FLAIR, type PostFlairKind } from '../../shared/rules';
import { isPostId } from './store';

/** Sets a post's flair. Flair is decoration: if Reddit refuses, the post is fine without it. */
export const flairPost = async (postId: string, kind: PostFlairKind, text: string): Promise<void> => {
  if (!isPostId(postId)) return;
  try {
    await reddit.setPostFlair({ subredditName: context.subredditName, postId, text, ...POST_FLAIR[kind] });
  } catch (error) {
    console.warn('post flair failed', postId, error);
  }
};

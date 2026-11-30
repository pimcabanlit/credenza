import { makeResolver } from '@forge/resolver';
import type { PageResolvers } from '../shared/resolvers';

export const handler = makeResolver<PageResolvers>({
  getText: () => 'Hello, world!',
});

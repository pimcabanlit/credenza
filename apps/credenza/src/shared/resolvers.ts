// The resolver functions behind the global page, shared by the resolvers and the UI Kit frontend,
// so a mismatch between what the page sends and what the resolver returns fails the type check.

export type PageResolvers = {
  getText: (payload: { example: string }) => string;
};

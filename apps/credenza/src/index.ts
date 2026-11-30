// Entry points named by `handler` in manifest.yml (file.export, resolved under src/).

export { handler } from './resolvers';
export { adminHandler } from './resolvers/admin';
export { handler as lifecycleHandler } from './lifecycle';
export { handler as jobsHandler } from './jobs/consumer';
